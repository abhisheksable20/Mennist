const express = require("express");
const router = express.Router();
const admin = require("firebase-admin");
const {ServerValue} = require("firebase-admin/database");
const jwt = require("jsonwebtoken");
const {validate} = require("express-validation");
const {getFunctions} = require("firebase-admin/functions");
const {isLoggedIn, chatIdFor} = require("../middleware/authenticUser");
const {globalLimiter, replyLimiter, dailyReplyLimiter, vibeLimiter, reportLimiter} = require("../middleware/rateLimiter");
const {replyValidation, replyLikeValidation, replyReportValidation, repliesOffValidation} = require("../validators/postValidator");
const {ApiError, sendApiError} = require("../errors");
const {requireSafe} = require("../moderation/checkContent");
const {avatarOf} = require("../dataProcessing/avatars");
const {replyPath, clearDeletedPost} = require("../replies/removeReply");
const cfg = require("../config/replies");
const {isTalosUid} = require("../config/talos");

const db = admin.database();
const increment = ServerValue.increment;
const notificationQueue = getFunctions().taskQueue("processNotification");
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

const checkId = (value, optional) => {
  if (optional && value === undefined) return null;
  if (typeof value !== "string" || !SAFE_ID.test(value)) throw new ApiError(400, "BAD_ID", "Something went wrong!");
  return value;
};

const handle = (fn) => async (req, res) => {
  try {
    return res.status(200).send(await fn(req, checkId(req.params.postId)));
  } catch (err) {
    if (sendApiError(res, err)) return;
    console.error("Replies error:", err);
    return res.status(500).send({message: "Something went wrong!"});
  }
};

// The post, if this person may see its replies (a paid post's replies would give its story away)
const openPost = async (postId, uid) => {
  const post = (await db.ref(`posts/${postId}`).get()).val();
  if (!post || !post.chatId) throw new ApiError(404, "NOT_FOUND", "Post not found.");
  if (post.price && post.chatId !== chatIdFor(uid) && !((await db.ref(`unlocks/${postId}/${uid}`).get()).val() > 0)) {
    throw new ApiError(402, "LOCKED", "Unlock this Vibe to see its replies.");
  }
  return post;
};

// A page of threads with their answers and everyone's avatar, so the client needs no request per reply
router.get("/posts/:postId/replies", isLoggedIn, globalLimiter, handle(async (req, postId) => {
  const {uid} = req.user;
  const before = checkId(req.query.before, true);
  const byTop = req.query.sort !== "new";

  let query = db.ref(`replies/${postId}`);
  query = byTop ? query.orderByChild("likes") : query.orderByKey();
  if (before) query = byTop ? query.endBefore(Number(req.query.likes) || 0, before) : query.endBefore(before);

  const [post, page, likedSnap, blocksSnap] = await Promise.all([
    openPost(postId, uid),
    query.limitToLast(cfg.PAGE).get(),
    db.ref(`replyLikes/${postId}/${uid}`).get(),
    db.ref(`blocks/${uid}`).get(),
  ]);
  if (post.repliesOff) return {replies: [], avatars: {}, next: null};

  const authors = new Map(); // chatId -> uid
  const liked = likedSnap.val() || {};
  const blocked = blocksSnap.val() || {};
  const shape = (id, r) => {
    if (!r.uid) return {id, at: r.at, removed: true};
    const chatId = chatIdFor(r.uid);
    authors.set(chatId, r.uid);
    return {
      id, chatId, text: r.text, at: r.at, likes: r.likes || 0,
      liked: liked[id] === true,
      mine: r.uid === uid,
      adult: r.adult === true,
      poster: chatId === post.chatId,
      hidden: r.reports >= cfg.HIDE_AFTER_REPORTS && r.uid !== uid,
    };
  };

  const replies = [];
  let last = null; // the oldest or least liked of this page: where the next one starts
  page.forEach((child) => {
    const r = child.val();
    if (!last) last = {before: child.key, likes: r.likes || 0};
    if (blocked[r.uid]) return;
    const answers = Object.entries(r.kids || {}).filter(([, k]) => k.uid && !blocked[k.uid]).map(([id, k]) => shape(id, k));
    if (r.uid || answers.length) replies.push({...shape(child.key, r), answers});
  });
  const avatars = {};
  await Promise.all([...authors].map(async ([chatId, id]) => {
    avatars[chatId] = await avatarOf(id);
  }));
  return {replies: replies.reverse(), avatars, next: page.numChildren() === cfg.PAGE ? last : null};
}));

// Reply to a Vibe, or answer a reply (parent). Answers stay one level deep: `to` is the answer being answered.
router.post("/posts/:postId/replies", isLoggedIn, replyLimiter, dailyReplyLimiter, validate(replyValidation), handle(async (req, postId) => {
  const {uid, chatId} = req.user;
  const {parent, to} = req.body;
  const text = req.body.text.trim();
  const [post, thread] = await Promise.all([
    openPost(postId, uid),
    parent ? db.ref(replyPath(postId, parent)).get().then((s) => s.val()) : null,
  ]);
  if (post.repliesOff) throw new ApiError(403, "REPLIES_OFF", "Replies are turned off for this Vibe.");

  const kids = (thread && thread.kids) || {};
  const target = parent ? (to ? kids[to] : thread) : null;
  if (parent && !(target && target.uid)) throw new ApiError(404, "REPLY_GONE", "That reply was removed.");
  if (Object.keys(kids).length >= cfg.MAX_ANSWERS) {
    throw new ApiError(409, "THREAD_FULL", "This thread is full. Add a new reply to the Vibe instead.");
  }

  // Who hears about it: the person answered, and whoever wrote the Vibe
  const owner = jwt.verify(post.chatId, process.env.JWT_SECRET_KEY);
  const others = [...new Set([target && target.uid, owner])].filter((id) => id && id !== uid && !isTalosUid(id));
  const blocks = await Promise.all(others.map((id) => db.ref(`blocks/${id}/${uid}`).get()));
  if (blocks.some((b) => b.exists())) throw new ApiError(403, "CANT_REPLY", "You can't reply here.");

  const {adult} = await requireSafe({reply: text});

  const at = Date.now();
  const id = db.ref(`replies/${postId}`).push().key;
  await db.ref().update({
    [replyPath(postId, id, parent)]: {uid, text, at, likes: 0, ...(adult && {adult})},
    [`users/${uid}/replies/${id}`]: parent ? `${postId}/${parent}` : postId,
    [`posts/${postId}/replyCount`]: increment(1),
  });
  if (await clearDeletedPost(postId)) {
    await db.ref(`users/${uid}/replies/${id}`).remove();
    throw new ApiError(404, "NOT_FOUND", "Post not found.");
  }

  // One waiting notification per post or thread, however many replies come in
  await Promise.all(others.map((userId) => {
    const answered = target && userId === target.uid;
    return notificationQueue.enqueue({
      eventId: answered ? `answer_${parent}` : `reply_${postId}`,
      userId, actorId: uid, type: answered ? "answer" : "reply", postId,
    });
  })).catch((err) => console.error("Reply notification failed:", err));

  return {id, chatId, text, at, likes: 0, liked: false, mine: true, poster: chatId === post.chatId, hidden: false, adult};
}));

// Like or unlike. The transaction counts each person once, even with several taps at the same time.
router.put("/posts/:postId/replies/:id/like", isLoggedIn, vibeLimiter, validate(replyLikeValidation), handle(async (req, postId) => {
  const id = checkId(req.params.id);
  const {on, parent} = req.body;
  const path = replyPath(postId, id, parent);
  if (!(await db.ref(`${path}/uid`).get()).exists()) throw new ApiError(404, "REPLY_GONE", "That reply was removed.");

  let was = null;
  const {committed} = await db.ref(`replyLikes/${postId}/${req.user.uid}/${id}`).transaction((cur) => {
    was = cur;
    if (!on) return null;
    return cur ? undefined : true;
  });
  if (on ? committed : was) await db.ref(`${path}/likes`).set(increment(on ? 1 : -1));
  return {liked: on};
}));

// Remove a reply: its writer, or the person whose Vibe it's on
router.delete("/posts/:postId/replies/:id", isLoggedIn, globalLimiter, handle(async (req, postId) => {
  const id = checkId(req.params.id);
  const path = replyPath(postId, id, checkId(req.query.parent, true));
  const [writerSnap, ownerSnap] = await Promise.all([db.ref(`${path}/uid`).get(), db.ref(`posts/${postId}/chatId`).get()]);
  const writer = writerSnap.val();
  if (!writer || (writer !== req.user.uid && ownerSnap.val() !== req.user.chatId)) {
    throw new ApiError(404, "REPLY_GONE", "That reply was removed.");
  }

  // One transaction, so two requests at once can't count it twice and an answer saved meanwhile is kept.
  // One with answers keeps its place (without author or text), so they stay readable.
  let author = null;
  await db.ref(path).transaction((cur) => {
    author = cur && cur.uid;
    if (!author) return cur;
    return cur.kids ? {...cur, uid: null, text: null, reports: null} : null;
  });
  if (author) {
    await db.ref().update({
      [`users/${author}/replies/${id}`]: null,
      [`posts/${postId}/replyCount`]: increment(-1),
    });
    await clearDeletedPost(postId);
  }
  return {removed: true};
}));

router.post("/posts/:postId/replies/:id/report", isLoggedIn, reportLimiter, validate(replyReportValidation), handle(async (req, postId) => {
  const id = checkId(req.params.id);
  const {reason, parent} = req.body;
  const path = replyPath(postId, id, parent);
  const author = (await db.ref(`${path}/uid`).get()).val();
  if (!author || author === req.user.uid) throw new ApiError(404, "REPLY_GONE", "That reply was removed.");

  // One report per person counts towards hiding it
  const {committed} = await db.ref(`reports/replies/${postId}/${id}/${req.user.uid}`)
      .transaction((cur) => cur ? undefined : {reason, timestamp: Date.now(), userUniqueId: author, parent: parent || null});
  if (committed) await db.ref(`${path}/reports`).set(increment(1));
  return {reported: true};
}));

// The writer of a Vibe turns its replies off (they're hidden, not deleted) or on again
router.put("/posts/:postId/replies-off", isLoggedIn, globalLimiter, validate(repliesOffValidation), handle(async (req, postId) => {
  const ref = db.ref(`posts/${postId}`);
  if ((await ref.child("chatId").get()).val() !== req.user.chatId) throw new ApiError(404, "NOT_FOUND", "Post not found.");
  await ref.child("repliesOff").set(req.body.off || null);
  return {off: req.body.off};
}));

module.exports = router;
