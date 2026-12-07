const admin = require("firebase-admin");
const crypto = require("crypto");

/*
  Login sessions are stored under a SHA-256 hash of the cookie, never the cookie itself.
  Someone holding a copy of the database (a leaked export, a backup) can't log in with it:
  a hash can't be turned back into the cookie, and sending a hash as the cookie hashes it again.
  The cookie is 32 random bytes, so a plain fast hash is enough (nothing to guess).
*/
const db = () => admin.database();

const sessionKey = (sessionId) => crypto.createHash("sha256").update(sessionId).digest("hex");

// Marks entries stored under the hash, so an old-style lookup never accepts a hash as a cookie
const HASHED = 2;

const newSessionRecord = (userId, createdAt, expiresAt) => ({userId, createdAt, expiresAt, v: HASHED});

// The session for a cookie, or null
const readSession = async (sessionId) => {
  const key = sessionKey(sessionId);
  const data = (await db().ref(`sessions/${key}`).get()).val();
  if (data) return data;

  // Sessions made before hashing were stored under the cookie: move them on first use
  const legacy = (await db().ref(`sessions/${sessionId}`).get()).val();
  if (!legacy || legacy.v === HASHED) return null;
  await db().ref().update({
    [`sessions/${key}`]: {...legacy, v: HASHED},
    [`sessions/${sessionId}`]: null,
  });
  return legacy;
};

// Every session of a user (all devices), as paths to clear in one update
const userSessionPaths = async (userId) => {
  const snap = await db().ref("sessions").orderByChild("userId").equalTo(userId).get();
  const paths = {};
  snap.forEach((child) => {
    paths[`sessions/${child.key}`] = null;
  });
  return paths;
};

module.exports = {sessionKey, newSessionRecord, readSession, userSessionPaths};
