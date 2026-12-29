const express = require("express");
const router = express.Router();
const admin = require("firebase-admin");
const {validate, Joi} = require("express-validation");
const {isLoggedIn} = require("../middleware/authenticUser");
const {globalLimiter, publicReadLimiter, postLimiter, dailyAiLimiter} = require("../middleware/rateLimiter");
const {toCardPost} = require("../dataProcessing/postsProcessing");
const {ApiError, sendApiError} = require("../errors");
const {isCharacter, dayKey, writeTomorrow, decide} = require("../talos/talosService");
const {PAGE} = require("../config/talos");

const db = admin.database();
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

const handle = (fn) => async (req, res) => {
  try {
    return res.status(200).send(await fn(req));
  } catch (err) {
    if (sendApiError(res, err)) return;
    console.error("Talos error:", err);
    return res.status(500).send({message: "Something went wrong!"});
  }
};

// A character's posts, newest first
router.get("/posts/:who", publicReadLimiter, handle(async (req) => {
  const {who} = req.params;
  const {before} = req.query;
  if (!isCharacter(who) || (before !== undefined && !(typeof before === "string" && SAFE_ID.test(before)))) {
    throw new ApiError(404, "NOT_FOUND", "Not found.");
  }
  const query = db.ref("posts").orderByChild("talos").startAt(who);
  const snap = await (before ? query.endBefore(who, before) : query.endAt(who)).limitToLast(PAGE).get();
  const posts = [];
  snap.forEach((child) => {
    posts.push(toCardPost(child.key, child.val()));
  });
  return {posts: posts.reverse(), more: posts.length === PAGE};
}));

// talos/owner is the chatId of the one account that approves posts, set by hand in the Firebase console
const isOwner = async (req, res, next) => {
  let owner;
  try {
    owner = (await db.ref("talos/owner").get()).val();
  } catch (ownerErr) {
    console.error("Talos owner read failed:", ownerErr);
    return res.status(500).send({message: "Something went wrong!"});
  }
  if (owner && String(owner).trim() === req.user.chatId) return next();
  return res.status(403).send({code: owner ? "NOT_OWNER" : "NO_OWNER", message: "Only the owner can open this page."});
};

// From today on: older ones stay in the database until the next writing
const allDrafts = async () => {
  const today = dayKey();
  return {today, days: (await db.ref("talos/drafts").orderByKey().startAt(today).get()).val() || {}};
};

router.get("/drafts", isLoggedIn, globalLimiter, isOwner, handle(allDrafts));

// Write tomorrow's posts now, when the evening run hasn't happened or missed some
router.post("/drafts", isLoggedIn, postLimiter, isOwner, dailyAiLimiter, handle(async () => {
  await writeTomorrow();
  return allDrafts();
}));

const decisionValidation = {
  params: Joi.object({day: Joi.string().pattern(/^\d{4}-\d\d-\d\d$/).required(), who: Joi.string().pattern(SAFE_ID).required()}),
  body: Joi.object({status: Joi.string().valid("new", "approved", "skipped").required()}),
};

router.put("/drafts/:day/:who", isLoggedIn, globalLimiter, isOwner, validate(decisionValidation), handle(async (req) => {
  await decide(req.params.day, req.params.who, req.body.status);
  return {status: req.body.status};
}));

module.exports = router;
