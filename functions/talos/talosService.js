const admin = require("firebase-admin");
const {getFunctions} = require("firebase-admin/functions");
const {chatIdFor} = require("../middleware/authenticUser");
const {MAX_TITLE} = require("../config/posts");
const {TIMEZONE_OFFSET_MINUTES} = require("../config/coins");
const {ApiError} = require("../errors");
const cfg = require("../config/talos");
const writeWithGemini = require("./writePosts");

const db = admin.database();
const publishQueue = getFunctions().taskQueue("publishTalos");

const IDS = Object.keys(cfg.CHARACTERS);
const DAY_MS = 24 * 60 * 60 * 1000;
const OFFSET_MS = TIMEZONE_OFFSET_MINUTES * 60 * 1000;

const isCharacter = (who) => IDS.includes(who);

// "2026-12-30": the date in India, daysAhead days from now
const dayKey = (daysAhead = 0, now = Date.now()) =>
  new Date(now + OFFSET_MS + daysAhead * DAY_MS).toISOString().slice(0, 10);

// One Echo a day, each character in turn. The others write Vibes.
const planFor = (day) => {
  const midnight = Date.parse(day) - OFFSET_MS;
  const echoTurn = Math.round(Date.parse(day) / DAY_MS) % IDS.length;
  return IDS.map((who, i) => ({
    who, kind: i === echoTurn ? "echo" : "vibe", at: midnight + cfg.CHARACTERS[who].hour * 60 * 60 * 1000,
  }));
};

/*
  talos/drafts/{day}/{who} = {kind, title, text, category, at, postId, status}, status: new, approved, skipped or live.
  Writes tomorrow's drafts that don't exist yet, with one Gemini request. Nothing is public until the owner approves it.
*/
const writeTomorrow = async () => {
  const day = dayKey(1);
  const [draftsSnap, recentSnap] = await Promise.all([db.ref("talos/drafts").get(), db.ref("talos/recent").get()]);
  const drafts = draftsSnap.val() || {};
  const recent = recentSnap.val() || {};
  const wanted = planFor(day).filter(({who}) => !(drafts[day] && drafts[day][who]));
  if (!wanted.length) return 0;

  const written = await writeWithGemini(wanted, recent);
  const updates = {};
  for (const {who, kind, at} of wanted) {
    const post = written[who];
    if (!post) continue;
    updates[`talos/drafts/${day}/${who}`] = {...post, kind, at, status: "new", postId: db.ref("posts").push().key};
    const opening = post.title || post.text.slice(0, MAX_TITLE);
    updates[`talos/recent/${who}`] = [...(recent[who] || []), opening].slice(-cfg.REMEMBER);
  }
  const count = Object.keys(updates).length / 2;
  if (!count) throw new Error("Gemini wrote no usable Talos posts");

  // Only today's and tomorrow's are kept
  const today = dayKey();
  Object.keys(drafts).filter((old) => old < today).forEach((old) => {
    updates[`talos/drafts/${old}`] = null;
  });
  await db.ref().update(updates);
  return count;
};

// The owner's choice. "new" takes an earlier choice back.
const decide = async (day, who, status) => {
  const ref = db.ref(`talos/drafts/${day}/${who}`);
  const draft = (await ref.get()).val();
  if (!draft) throw new ApiError(404, "NOT_FOUND", "This post isn't there anymore.");
  const {committed} = await ref.child("status").transaction((cur) => cur === "live" ? undefined : status);
  if (!committed) throw new ApiError(409, "LIVE", "This post is already live.");

  if (status === "approved" && draft.status !== "approved") {
    try {
      // Goes live at its time, or right away when that has passed
      await publishQueue.enqueue({day, who}, draft.at > Date.now() ? {scheduleTime: new Date(draft.at)} : {});
    } catch (queueErr) {
      await ref.child("status").set(draft.status);
      throw queueErr;
    }
  }
};

// Runs at a draft's time. Its post id is fixed, so running twice still makes one post.
const publish = async (day, who) => {
  const path = `talos/drafts/${day}/${who}`;
  const draft = (await db.ref(path).get()).val();
  if (!draft || draft.status !== "approved") return false;
  const {kind, title, text, category, postId} = draft;
  const timestamp = Date.now();
  await db.ref().update({
    [`${path}/status`]: "live",
    ...(kind === "echo" ?
      // Only shown on the Echoes page: it isn't in echoFeed, so it can never be anyone's match
      {"talos/echo": {who, text, timestamp}} :
      {[`posts/${postId}`]: {title, content: text, category, timestamp, isAdult: false, chatId: chatIdFor(`talos_${who}`), talos: who}}),
  });
  return true;
};

const todaysEcho = async () => {
  const echo = (await db.ref("talos/echo").get()).val();
  return echo && Date.now() - echo.timestamp < cfg.ECHO_SHOWN_MS ? echo : null;
};

module.exports = {isCharacter, dayKey, planFor, writeTomorrow, decide, publish, todaysEcho};
