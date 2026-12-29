require("dotenv").config();
const {onRequest} = require("firebase-functions/v2/https");
const {defineInt} = require("firebase-functions/params");
const admin = require("firebase-admin");

if (!admin.apps.length) {
  admin.initializeApp();
}

// Cap scaling so a flood of requests can't run up your bill.
const maxInst = defineInt("MAX_INSTANCES", {default: 5});

/*
  The API app (Express, rate limiter + its Redis connection, Gemini, routes) is
  built on the first API request. Background functions load this same file but
  never build it, so they start faster and open no Redis connection.
*/
let app = null;
const buildApp = () => {
  const express = require("express");
  const cors = require("cors");
  const cookieParser = require("cookie-parser");
  const {ValidationError} = require("express-validation");
  const {ipLimiter} = require("./middleware/rateLimiter");

  // Express 4 doesn't catch errors from async handlers: a route that throws
  // would hang until the function times out. Pass them to the error handler.
  const Layer = require("express/lib/router/layer");
  if (!Layer.prototype.__asyncSafe) {
    const handle = Layer.prototype.handle_request;
    Layer.prototype.handle_request = function(req, res, next) {
      if (this.handle.length > 3) return handle.call(this, req, res, next);
      try {
        const out = this.handle(req, res, next);
        if (out && typeof out.catch === "function") out.catch(next);
      } catch (err) {
        next(err);
      }
    };
    Layer.prototype.__asyncSafe = true;
  }

  app = express();
  app.disable("x-powered-by");
  app.disable("etag"); // API answers are per-user and change often

  // Per-environment config comes from functions/.env.<projectId>
  // (.env.drumkit-5b886 for dev, .env.mennist-4dda7 for prod).
  // If a variable is missing, fall back to the strict PROD values (fail closed).
  const list = (value, fallback) =>
    value ?
      value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) :
      fallback;

  const allowedOrigins = list(process.env.ALLOWED_ORIGINS, [
    "https://mennist.com",
    "https://www.mennist.com",
  ]);

  const ALLOWED_HOSTS = new Set(list(process.env.ALLOWED_HOSTS, [
    "mennist.com",
    "www.mennist.com",
    "mennist-4dda7.web.app",
  ]));

  const corsOptions = {
    origin: function(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    credentials: true,
  };


  // 1. The app runs behind Google's proxy, so trust it to get the real user IP.
  //    Without this, every user looks like the same IP and shares one rate limit.
  app.set("trust proxy", 1);

  // 2. Host check: only accept requests that arrive through allowed hosts.
  //    Scanners hitting the raw run.app URL get an instant empty 403.
  //    (Noise reduction, not authentication: headers can be spoofed.)
  app.use((req, res, next) => {
    if (process.env.FUNCTIONS_EMULATOR) return next(); // keep local dev working
    const host = (req.get("x-forwarded-host") || req.hostname || "")
        .split(",")[0].trim().toLowerCase();
    if (!ALLOWED_HOSTS.has(host)) return res.status(403).end();
    next();
  });

  app.use(cors(corsOptions));
  app.options("*", cors(corsOptions));

  // API responses carry personal data: never cache them anywhere
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  // 3. Parsers (bodies are small JSON; files go straight to Storage)
  app.use(express.json({limit: "100kb"}));
  app.use(cookieParser());

  // 4. App-wide IP rate limit.
  //    After CORS/OPTIONS (preflight requests don't count), before any route or DB read.
  app.use(ipLimiter);

  // Post CRUD operation route
  app.use("/api", require("./routes/posts"));
  app.use("/api", require("./routes/replies"));

  // Echoes operation route
  app.use("/api/echoes", require("./routes/echoes"));

  // Post CRUD operation route for user
  app.use("/api/user", require("./routes/userOperation"));
  app.use("/api/user", require("./routes/recovery"));

  // Chats operation route
  app.use("/api/chats", require("./routes/chats"));

  // Post tracking operations route
  app.use("/api/actions", require("./routes/postTracking"));

  // Sakesnake Coins: wallet, streak, shop and transfers
  app.use("/api/coins", require("./routes/coins"));

  // The Talos: their pages, and the owner's approval page
  app.use("/api/talos", require("./routes/talos"));

  // Handle validation error
  app.use((err, req, res, next) => {
    if (err instanceof ValidationError) {
      return res.status(err.statusCode).json(err.details);
    }
    if (err && (err.type === "entity.parse.failed" || err.type === "entity.too.large")) {
      return res.status(err.status || 400).json({message: "Invalid request body"});
    }
    if (err && err.message === "Not allowed by CORS") {
      return res.status(403).end();
    }
    console.error("Unhandled API error:", req.method, req.path, err);
    if (res.headersSent) return next(err);
    return res.status(500).json({
      message: "Internal server error",
    });
  });

  return app;
};

exports.api = onRequest({region: "us-central1", maxInstances: maxInst}, (req, res) => (app || buildApp())(req, res));
const {deleteUserData, postVibeCheck, matchEchoes, processNotification} = require("./bgTasks/cloudTasks");

exports.processNotification = processNotification;
exports.deleteUserData = deleteUserData;
exports.postVibeCheck = postVibeCheck;
exports.matchEchoes = matchEchoes;

// Sakesnake Coins scheduled jobs
const {expireCoinTransfers, coinStreakReminders} = require("./bgTasks/coinTasks");

exports.expireCoinTransfers = expireCoinTransfers;
exports.coinStreakReminders = coinStreakReminders;

// Talos posts: written every evening, published once approved
const {writeTalosPosts, publishTalos} = require("./bgTasks/talosTasks");

exports.writeTalosPosts = writeTalosPosts;
exports.publishTalos = publishTalos;

// Compresses photos uploaded for posts
exports.processPostPhoto = require("./bgTasks/postPhotos").processPostPhoto;
exports.processPostVideo = require("./bgTasks/postVideos").processPostVideo;

