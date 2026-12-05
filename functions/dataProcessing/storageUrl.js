const admin = require("firebase-admin");

// Permanent download link for a Storage file that has a download token
// (served by Firebase's CDN, never by these functions)
module.exports = (name, token) => {
  const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST ?
    `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}` : "https://firebasestorage.googleapis.com";
  return `${host}/v0/b/${admin.storage().bucket().name}/o/${encodeURIComponent(name)}?alt=media&token=${token}`;
};
