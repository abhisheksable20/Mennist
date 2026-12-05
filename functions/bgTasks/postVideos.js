const admin = require("firebase-admin");
const {onTaskDispatched} = require("firebase-functions/v2/tasks");
const {execFile} = require("child_process");
const crypto = require("crypto");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const cfg = require("../config/posts").video;
const storageUrl = require("../dataProcessing/storageUrl");

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.database();
const bucket = () => admin.storage().bucket();
const videoDir = (uid, postId) => `postVideos/${uid}/${postId}/`;

// A video we refuse: the post is dropped and the writer is told why (no retry)
const refuse = (message) => Object.assign(new Error(message), {refused: true});

// Run ffmpeg. Resolves with its exit code and output, so a probe (which "fails" on purpose) can be read.
const ffmpeg = (args, buffer = false) => new Promise((resolve, reject) => {
  execFile(require("ffmpeg-static"), ["-hide_banner", "-nostdin", "-loglevel", "info", ...args],
      {encoding: buffer ? "buffer" : "utf8", maxBuffer: 32 * 1024 * 1024},
      (err, stdout, stderr) => err && typeof err.code !== "number" ? reject(err) :
        resolve({code: err ? err.code : 0, stdout, stderr: String(stderr)}));
});

// What ffmpeg says about a file. null if it isn't a video it can read.
const probe = (log) => {
  const container = (/^Input #0, ([^ ]+), from/m.exec(log) || [])[1];
  const d = /Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(log);
  const v = /Stream #0:\d+[^\n]*?: Video: ([^\n]+)/.exec(log);
  const size = v && /, (\d{2,5})x(\d{2,5})\b/.exec(v[1]);
  if (!container || !d || !size) return null;
  const a = /Stream #0:\d+[^\n]*?: Audio: (\w+)/.exec(log);
  return {
    container,
    seconds: d[1] * 3600 + d[2] * 60 + Number(d[3]),
    kbps: Number((/bitrate: (\d+) kb\/s/.exec(log) || [])[1]) || Infinity,
    codec: v[1].split(/[ ,]/)[0],
    yuv420p: /\byuv420p\b/.test(v[1]),
    width: Number(size[1]),
    height: Number(size[2]),
    fps: Number((/([\d.]+) fps/.exec(v[1]) || [])[1]) || 0,
    rotated: /rotation of|rotate\s*:/.test(log),
    audio: a ? a[1] : null,
  };
};

// Already small, web-ready MP4s are only repackaged (no re-encoding)
const canCopy = (v) => v.container.startsWith("mov,mp4") && v.codec === "h264" && v.yuv420p && !v.rotated &&
  Math.min(v.width, v.height) <= cfg.SHORT_EDGE && v.fps <= cfg.MAX_FPS + 0.5 &&
  v.kbps <= cfg.COPY_MAX_KBPS && (!v.audio || v.audio === "aac");

const outputArgs = (v) => {
  // Location, device and other metadata are dropped either way
  const common = ["-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1",
    "-t", String(cfg.MAX_SECONDS), "-movflags", "+faststart"];
  if (canCopy(v)) return [...common, "-c", "copy"];
  const e = cfg.SHORT_EDGE;
  // 720 on the short side (never enlarged), even sizes for H.264. ffmpeg turns phone videos upright first.
  const scale = `scale='if(gte(iw,ih),-2,trunc(min(${e},iw)/2)*2)':'if(gte(iw,ih),trunc(min(${e},ih)/2)*2,-2)'`;
  return [...common, "-vf", `${scale},format=yuv420p`, "-fpsmax", String(cfg.MAX_FPS),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", String(cfg.CRF),
    "-maxrate", `${cfg.MAX_KBPS}k`, "-bufsize", `${cfg.MAX_KBPS * 2}k`,
    "-c:a", "aac", "-b:a", `${cfg.AUDIO_KBPS}k`, "-ac", "2"];
};

// Upload a finished file with a download token, so it has a permanent CDN link
const save = async (local, name, contentType, extra = {}) => {
  const token = crypto.randomUUID();
  await bucket().upload(local, {destination: name, resumable: false, metadata: {
    contentType, cacheControl: "public, max-age=31536000, immutable",
    metadata: {firebaseStorageDownloadTokens: token, ...extra},
  }});
  return storageUrl(name, token);
};

const notify = (uid, postId, type, title, message) => ({
  [`users/${uid}/notification/${type}_${postId}`]: {type, title, message, postId, timestamp: Date.now()},
});

// Drop a post whose video can't be used and tell its writer
const dropPost = async (postId, pending, message) => {
  await bucket().deleteFiles({prefix: videoDir(pending.uid, postId), force: true}).catch(() => {});
  await db.ref().update({
    [`pendingVideoPosts/${postId}`]: null,
    ...notify(pending.uid, postId, "videoFailed", "Your video wasn't posted", message),
  });
};

/*
  Turn the uploaded original into the video people see, then publish the post POST /posts saved.
  Check it really is a video of at most 60 s, make a 720p H.264 MP4 (or just repackage one that's
  already small), take a poster frame, delete the original, and write the post in one update.
*/
const processVideoPost = async (postId) => {
  const pendingRef = db.ref(`pendingVideoPosts/${postId}`);
  const pending = (await pendingRef.get()).val();
  if (!pending) return; // already published or dropped
  const dir = videoDir(pending.uid, postId);
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "video-"));
  const input = path.join(tmp, "in");
  const output = path.join(tmp, "video.mp4");
  try {
    try {
      await bucket().file(dir + "raw").download({destination: input});
    } catch (err) {
      if (err.code === 404) throw refuse("The upload didn't finish. Try posting it again.");
      throw err;
    }
    const v = probe((await ffmpeg(["-i", input])).stderr);
    if (!v || !cfg.CONTAINERS.includes(v.container)) throw refuse("This file isn't a video we can play. Try an MP4 or MOV.");
    if (v.seconds > cfg.MAX_SECONDS + 1) throw refuse(`Videos can be up to ${cfg.MAX_SECONDS} seconds.`);

    const made = await ffmpeg(["-i", input, ...outputArgs(v), output]);
    if (made.code !== 0) throw refuse("This video couldn't be read. Try another one.");
    const frame = await ffmpeg(["-ss", String(Math.min(1, v.seconds / 2)), "-i", output,
      "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1"], true);
    if (frame.code !== 0 || !frame.stdout.length) throw refuse("This video couldn't be read. Try another one.");

    const sharp = require("sharp");
    sharp.cache(false);
    const still = sharp(frame.stdout);
    const [{width, height}, posterBytes, blur] = await Promise.all([
      still.metadata(),
      still.clone().webp({quality: 70}).toBuffer(),
      still.clone().resize(16).webp({quality: 50}).toBuffer(),
    ]);
    await fs.writeFile(path.join(tmp, "poster.webp"), posterBytes);
    const [url, poster] = await Promise.all([
      save(output, dir + "video.mp4", "video/mp4"),
      save(path.join(tmp, "poster.webp"), dir + "poster.webp", "image/webp"),
    ]);
    await bucket().file(dir + "raw").delete({ignoreNotFound: true});

    // Free posts: the video for everyone. Paid posts: only a blurred frame until unlocked.
    const video = {url, poster, w: width, h: height, seconds: Math.max(1, Math.round(Math.min(v.seconds, cfg.MAX_SECONDS)))};
    const {post, profile, paid} = pending;
    const updates = {
      [`pendingVideoPosts/${postId}`]: null,
      ...notify(pending.uid, postId, "videoReady", "Your video is live", "Your vibe with a video is posted."),
    };
    if (paid) {
      post.video = {w: video.w, h: video.h, seconds: video.seconds};
      post.blur = "data:image/webp;base64," + blur.toString("base64");
      updates[`postPaid/${postId}`] = {...paid, video};
    } else {
      post.video = video;
    }
    profile.video = true;
    updates[`posts/${postId}`] = post;
    updates[`users/${pending.uid}/posts/${postId}`] = profile;
    await db.ref().update(updates);
  } catch (err) {
    if (!err.refused) throw err; // Storage or network trouble: Cloud Tasks tries again
    console.warn("Post video refused:", postId, err.message);
    await dropPost(postId, pending, err.message);
  } finally {
    await fs.rm(tmp, {recursive: true, force: true});
  }
};

/*
  Runs once, a while after an upload link was given out.
  Deletes an original that was never posted, or drops a post whose video still isn't done
  (every processing attempt failed).
*/
const cleanUpDraft = async (uid, postId) => {
  const pending = (await db.ref(`pendingVideoPosts/${postId}`).get()).val();
  if (pending) return dropPost(postId, pending, "Your video took too long to process. Try posting it again.");
  await bucket().file(videoDir(uid, postId) + "raw").delete({ignoreNotFound: true});
};

// Queued by the API: {postId} once the post is sent, {uid, postId, cleanup: true} when the upload link is made.
// 2 vCPUs encode a 60 s clip in well under a minute; one video per instance keeps memory predictable.
exports.processPostVideo = onTaskDispatched({
  region: "us-central1",
  memory: "2GiB",
  cpu: 2,
  concurrency: 1,
  maxInstances: 5,
  timeoutSeconds: 540,
  retryConfig: {maxAttempts: 3, minBackoffSeconds: 30},
  rateLimits: {maxConcurrentDispatches: 5},
}, ({data}) => data.cleanup ? cleanUpDraft(data.uid, data.postId) : processVideoPost(data.postId));

exports.processVideoPost = processVideoPost;
exports.cleanUpDraft = cleanUpDraft;
