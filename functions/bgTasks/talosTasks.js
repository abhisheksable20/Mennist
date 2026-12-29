const {onSchedule} = require("firebase-functions/v2/scheduler");
const {onTaskDispatched} = require("firebase-functions/tasks");
const {WRITE_AT, AUTO_PROJECT} = require("../config/talos");
const {writeTomorrow, publish} = require("../talos/talosService");

// Every evening: write tomorrow's Talos posts for the owner to approve
exports.writeTalosPosts = onSchedule({
  schedule: WRITE_AT,
  timeZone: "Asia/Kolkata",
  region: "us-central1",
  timeoutSeconds: 180,
  retryCount: 2,
}, async () => {
  if (process.env.GCLOUD_PROJECT !== AUTO_PROJECT) return;
  console.log(`Wrote ${await writeTomorrow()} Talos drafts`);
});

// Queued when the owner approves a post, and runs at the post's time
exports.publishTalos = onTaskDispatched({retryConfig: {maxAttempts: 5, minBackoffSeconds: 30}}, async (request) => {
  await publish(request.data.day, request.data.who);
});
