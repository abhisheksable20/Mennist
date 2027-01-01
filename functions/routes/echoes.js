const express = require("express");
const router = express.Router();
const admin = require("firebase-admin");
const {isLoggedIn} = require("../middleware/authenticUser");
const {validate} = require("express-validation");
const {echoValidation} = require("../validators/postValidator");
const {globalLimiter, postLimiter, dailyAiLimiter} = require("../middleware/rateLimiter");
const {getFunctions} = require("firebase-admin/functions");
const {userEchoesFetching, parseEndAt} = require("../dataProcessing/postsProcessing");
const {todaysEcho} = require("../talos/talosService");
const {startEchoRematch, CoinError} = require("../coins/coinService");
const {REASONS} = require("../config/moderation");

const echoMatchingQueue = getFunctions().taskQueue("matchEchoes");

const db = admin.database();

const retrieveLimit = 10;
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

// Fetch only user echoes from the database
router.get("/", isLoggedIn, globalLimiter, async (req, res) => {
  const endAt = parseEndAt(req.query.endAt);
  const userId = req.user.uid;
  try {
    const ref = db.ref(`echoes/${userId}`);
    // The first page also brings Today's Echo, so the page needs no second request
    const [data, today] = await Promise.all([
      userEchoesFetching(ref, endAt, retrieveLimit),
      req.query.first ? todaysEcho() : null,
    ]);
    if (today) data.today = today;

    return res.status(200).send(data);
  } catch (fetchEchoErr) {
    console.log("User echoes fetching error: ", fetchEchoErr);
    return res.status(500).send("Something went wrong!");
  }
});

// Fetch single echo from the database
router.get("/echo/:echoId", isLoggedIn, globalLimiter, async (req, res) => {
  const userId = req.user.uid;
  const echoId = req.params.echoId;

  if (!SAFE_ID.test(echoId || "")) {
    return res.status(400).send({error: "Something went wrong!"});
  }

  try {
    const snapshot = await db.ref(`echoes/${userId}/${echoId}`).once("value");
    if (!snapshot.exists()) {
      return res.status(404).send({error: "No echo found!"});
    }

    const data = snapshot.val();
    const echo = {
      id: snapshot.key,
      ...data,
    };

    return res.status(200).send(echo);
  } catch (echoFetchErr) {
    console.log("Single Echo Fetching Error: ", echoFetchErr);
    return res.status(500).send("Something went wrong!");
  }
});

// Fetch echoes matches from the database
router.get("/:echoId", isLoggedIn, globalLimiter, async (req, res) => {
  try {
    const userId = req.user.uid;
    const echoId = req.params.echoId;

    if (!SAFE_ID.test(echoId || "")) {
      return res.status(400).send({
        error: "Echo Id is required!",
      });
    }

    const snapshot = await db.ref(`echoMatches/${userId}/${echoId}`).once("value");

    if (!snapshot.exists()) {
      return res.status(404).send({
        status: "processing",
        matches: [],
        message: "Dream matching is still processing.",
      });
    }

    const data = snapshot.val();

    if (data.status === "failed") {
      return res.status(200).send({
        status: "failed",
        matches: [],
      });
    }

    const matches = Array.isArray(data.matches) ? data.matches : [];

    return res.status(200).send({
      status: data.status || "completed",
      matches,
      // Not shared: why, for the writer
      ...(data.reason && {code: data.reason === "care" ? "CARE" : "REFUSED", message: REASONS[data.reason]}),
    });
  } catch (echoFetchError) {
    console.log("Error while fetching the echo matches: ", echoFetchError);
    return res.status(500).send({error: "Something went wrong!"});
  }
});

// Submit people echoes
router.post("/submitEcho", isLoggedIn, postLimiter, dailyAiLimiter, validate(echoValidation), async (req, res) => {
  try {
    const userId = req.user.uid;
    const {echo} = req.body;
    const chatId = req.user.chatId;

    const timestamp = Date.now();

    // Only the writer can see it: matchEchoes checks it, then adds it to the shared list (echoFeed)
    const echoId = db.ref(`echoes/${userId}`).push().key;
    await db.ref(`echoes/${userId}/${echoId}`).set({echo, timestamp, status: "processing", chatId});

    // Queue Gemini matching
    await echoMatchingQueue.enqueue({
      userId,
      echoId,
      echo,
    });

    return res.status(200).send("Save successfully!");
  } catch (echoSubmitError) {
    console.log("Echo Submittion Error: ", echoSubmitError);
    return res.status(500).send("Internal server error!");
  }
});

// Rematch an echo: free a few times a day, then it costs coins.
// POST so a link or image on another site can't trigger a paid rematch.
router.post("/rematch/:echoId", isLoggedIn, postLimiter, dailyAiLimiter, async (req, res) => {
  const echoId = req.params.echoId;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(echoId || "")) {
    return res.status(400).send({success: false, error: "Invalid echo."});
  }

  try {
    const result = await startEchoRematch(req.user.uid, echoId, (payload) => echoMatchingQueue.enqueue(payload));
    return res.status(202).send({success: true, message: "Echo matching started.", ...result});
  } catch (rematchErr) {
    if (rematchErr instanceof CoinError) {
      return res.status(rematchErr.status).send({
        success: false, code: rematchErr.code, error: rematchErr.message, message: rematchErr.message,
      });
    }
    console.log("Echo Rematching Error: ", rematchErr);
    return res.status(500).send({
      success: false,
      error: "Internal server error",
    });
  }
});


module.exports = router;
