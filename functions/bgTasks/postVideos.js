const admin = require("firebase-admin");
const {onTaskDispatched} = require("firebase-functions/v2/tasks");
const {getFunctions} = require("firebase-admin/functions");
const {execFile} = require("child_process");
const crypto = require("crypto");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const cfg = require("../config/posts").video;
const storageUrl = require("../dataProcessing/storageUrl");
const postRemoval = require("../dataProcessing/postRemoval");
const {photoDir, videoDir, CACHE_CONTROL, blurPreview} = require("../dataProcessing/postMedia");
const {recordDailyPost} = require("../coins/coinService");
const {checkContent} = require("../moderation/checkContent");
const safety = require("../config/moderation");

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.database();
const bucket = () => admin.storage().bucket();

// A video we refuse: the post is dropped and the writer is told why (no retry)
const refuse = (message) => Object.assign(new Error(message), {refused: true});

// Before every -i: ffmpeg may only read local files, and only as MP4/MOV or Matroska/WebM.
// An upload can't make it open a playlist, fetch a URL or read another file on the server.
const SAFE_INPUT = ["-protocol_whitelist", "file", "-format_whitelist", cfg.CONTAINERS.join(",")];

// Run ffmpeg. Resolves with its exit code and output, so a probe (which "fails" on purpose) can be read.
// A run that takes too long is stopped and reported as code -1.
const ffmpeg = (args, buffer = false) => new Promise((resolve, reject) => {
  execFile(require("ffmpeg-static"), ["-hide_banner", "-nostdin", "-loglevel", "info", ...args],
      {encoding: buffer ? "buffer" : "utf8", maxBuffer: 32 * 1024 * 1024, timeout: cfg.FFMPEG_TIMEOUT_MS, killSignal: "SIGKILL"},
      (err, stdout, stderr) => {
        if (err && err.killed) return resolve({code: -1, stdout, stderr: String(stderr)});
        if (err && typeof err.code !== "number") return reject(err);
        resolve({code: err ? err.code : 0, stdout, stderr: String(stderr)});
      });
});

// What ffmpeg says about a file. null if it isn't a video it can read.
const probe = (log) => {
  const container = (/^Input #0, ([^ ]+), from/m.exec(log) || [])[1];
  // Recorders that stream (browser MediaRecorder, some screen recorders) write WebM without a
  // length: "Duration: N/A". Those aren't refused; the length is read from the finished MP4.
  const d = /Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(log);
  // The first real video stream (not cover art)
  const v = [...log.matchAll(/Stream #0:\d+[^\n]*?: Video: ([^\n]+)/g)].find((m) => !/attached pic/.test(m[1]));
  const size = v && /, (\d{2,5})x(\d{2,5})\b/.exec(v[1]);
  if (!container || !/^ *Duration: /m.test(log) || !size) return null;
  const a = /Stream #0:\d+[^\n]*?: Audio: (\w+)/.exec(log);
  return {
    container,
    index: /Stream #0:(\d+)/.exec(v[0])[1],
    seconds: d ? d[1] * 3600 + d[2] * 60 + Number(d[3]) : null, // null: unknown until made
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
  const map = ["-map", `0:${v.index}`, "-map", "0:a:0?"];
  // Location, device and other metadata are dropped either way
  const common = [...map, "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1",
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

// A few small frames, spread over the whole video, for the safety check
const checkFrames = async (video, seconds, dir) => {
  const count = Math.min(safety.MAX_FRAMES, Math.max(safety.MIN_FRAMES, Math.ceil(seconds / safety.FRAME_EVERY_SECONDS)));
  const edge = safety.FRAME_EDGE;
  const {code} = await ffmpeg([...SAFE_INPUT, "-i", video, "-vf",
    `fps=${(count / seconds).toFixed(4)},scale=${edge}:${edge}:force_original_aspect_ratio=decrease`,
    "-frames:v", String(count), "-q:v", "4", path.join(dir, "check-%d.jpg")]);
  const names = (await fs.readdir(dir)).filter((name) => name.startsWith("check-"));
  if (code !== 0 || !names.length) throw refuse("This video couldn't be read. Try another one.");
  return Promise.all(names.map(async (name) => ({data: await fs.readFile(path.join(dir, name)), mimeType: "image/jpeg"})));
};

// Upload a finished file with a download token, so it has a permanent CDN link
const save = async (local, name, contentType, extra = {}) => {
  const token = crypto.randomUUID();
  await bucket().upload(local, {destination: name, resumable: false, metadata: {
    contentType, cacheControl: CACHE_CONTROL,
    metadata: {firebaseStorageDownloadTokens: token, ...extra},
  }});
  return storageUrl(name, token);
};

// The account still exists (it may be deleted while its video is being made)
const accountExists = async (uid) => (await db.ref(`users/${uid}/userDetail/publicKey`).get()).exists();

const notify = (uid, postId, type, title, message) => ({
  [`users/${uid}/notification/${type}_${postId}`]: {type, title, message, postId, timestamp: Date.now()},
  [`users/${uid}/notificationIds/${type}_${postId}`]: true, // counted by the bell
});

// Held by the run processing a video, so a duplicate task never works on the same post at the same
// time. Longer than the function timeout, so a run that crashed lets the next retry in.
const LEASE_MS = 10 * 60 * 1000;
const busy = () => new Error("Another run is processing this video"); // Cloud Tasks retries later

// Drop a post whose video can't be used and tell its writer
const dropPost = async (postId, pending, message) => {
  await bucket().deleteFiles({prefix: videoDir(pending.uid, postId), force: true}).catch(() => {});
  // No notification for a deleted account: writing one would bring back a users/{uid} node
  await db.ref().update({
    [`pendingVideoPosts/${postId}`]: null,
    ...(await accountExists(pending.uid) ?
      notify(pending.uid, postId, "videoFailed", "Your video wasn't posted", message) : {}),
  });
};

/*
  Turn the uploaded original into the video people see, then publish the post POST /posts saved.
  Check it really is a video of at most 60 s, make a 720p H.264 MP4 (or just repackage one that's
  already small), take a poster frame, delete the original, and write the post in one update.
*/
const processVideoPost = async (postId) => {
  const pendingRef = db.ref(`pendingVideoPosts/${postId}`);
  const now = Date.now();
  // Take the lease. (A null first guess is returned unchanged, so the real value is always checked.)
  const {committed, snapshot} = await pendingRef.transaction((cur) =>
    !cur ? cur : cur.lease > now ? undefined : {...cur, lease: now + LEASE_MS});
  if (!committed) throw busy();
  const pending = snapshot.val();
  if (!pending) return; // already published or dropped
  const dir = videoDir(pending.uid, postId);
  if ((await db.ref(`users/${pending.uid}/posts/${postId}`).get()).exists()) {
    return pendingRef.remove(); // published by an earlier run
  }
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
    const v = probe((await ffmpeg([...SAFE_INPUT, "-i", input])).stderr);
    if (!v || !cfg.CONTAINERS.includes(v.container)) throw refuse("This file isn't a video we can play. Try an MP4 or MOV.");
    if (v.seconds > cfg.MAX_SECONDS + 1) throw refuse(`Videos can be up to ${cfg.MAX_SECONDS} seconds.`);
    if (Math.max(v.width, v.height) > cfg.MAX_EDGE || v.width * v.height > cfg.MAX_PIXELS) {
      throw refuse("Videos can be up to 4K.");
    }

    const made = await ffmpeg([...SAFE_INPUT, "-i", input, ...outputArgs(v), output]);
    if (made.code !== 0) throw refuse("This video couldn't be read. Try another one.");
    // Length unknown up front: read it from the MP4 we made (already cut to MAX_SECONDS by -t)
    let seconds = v.seconds;
    if (seconds === null) {
      const out = probe((await ffmpeg([...SAFE_INPUT, "-i", output])).stderr);
      seconds = out && out.seconds;
      if (!seconds) throw refuse("This video couldn't be read. Try another one.");
    }
    const frame = await ffmpeg(["-ss", String(Math.min(1, seconds / 2)), ...SAFE_INPUT, "-i", output,
      "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1"], true);
    if (frame.code !== 0 || !frame.stdout.length) throw refuse("This video couldn't be read. Try another one.");

    // The text was checked when it was sent. If Gemini doesn't answer, this throws and the task is tried again.
    const check = await checkContent({title: pending.post.title}, {images: await checkFrames(output, seconds, tmp)});
    if (check.reason) throw refuse(safety.REASONS[check.reason]);

    const sharp = require("sharp");
    sharp.cache(false);
    const still = sharp(frame.stdout);
    const [{width, height}, posterBytes, blur] = await Promise.all([
      still.metadata(),
      still.clone().webp({quality: 70}).toBuffer(),
      blurPreview(still.clone()),
    ]);
    await fs.writeFile(path.join(tmp, "poster.webp"), posterBytes);
    const [url, poster] = await Promise.all([
      save(output, dir + "video.mp4", "video/mp4"),
      save(path.join(tmp, "poster.webp"), dir + "poster.webp", "image/webp"),
    ]);
    await bucket().file(dir + "raw").delete({ignoreNotFound: true});

    // Free posts: the video for everyone. Paid posts: only a blurred frame until unlocked.
    const video = {url, poster, w: width, h: height, seconds: Math.max(1, Math.round(Math.min(seconds, cfg.MAX_SECONDS)))};
    const {post, profile, paid} = pending;
    const updates = {
      [`pendingVideoPosts/${postId}`]: null,
      ...notify(pending.uid, postId, "videoReady", "Your video is live", "Your vibe with a video is posted."),
    };
    if (paid) {
      post.video = {w: video.w, h: video.h, seconds: video.seconds};
      post.blur = blur;
      updates[`postPaid/${postId}`] = {...paid, video};
    } else {
      post.video = video;
    }
    profile.video = true;
    if (check.adult) post.isAdult = profile.isAdult = true;
    updates[`posts/${postId}`] = post;
    updates[`users/${pending.uid}/posts/${postId}`] = profile;
    // The writer may have deleted their profile while the video was being made
    if (!(await pendingRef.get()).exists() || !(await accountExists(pending.uid))) {
      await pendingRef.remove();
      await bucket().deleteFiles({prefix: dir, force: true});
      return;
    }
    await db.ref().update(updates);
    // A deletion that ran in the moment between that check and the write would leave the post
    // behind: check again and take it down
    if (!(await accountExists(pending.uid))) {
      await db.ref().update({...postRemoval(postId), [`users/${pending.uid}`]: null});
      await bucket().deleteFiles({prefix: dir, force: true});
      return;
    }

    // Streak + coins once the post is really live (a refused video never counts)
    await recordDailyPost(pending.uid, (paid && paid.content) || post.content)
        .catch((coinErr) => console.error("Streak update failed:", coinErr));
  } catch (err) {
    if (!err.refused) {
      // Storage or network trouble: free the lease so Cloud Tasks' retry can start right away
      await pendingRef.child("lease").transaction((lease) => lease === now + LEASE_MS ? null : lease).catch(() => {});
      throw err;
    }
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
  An upload link still works for a week, so a draft that was never posted is checked once more (last) after that.
*/
const cleanUpDraft = async (uid, postId, photos = false, last = false) => {
  if (!photos) {
    const pending = (await db.ref(`pendingVideoPosts/${postId}`).get()).val();
    if (pending && pending.lease > Date.now()) throw busy(); // being processed right now: look again later
    if (pending) return dropPost(postId, pending, "Your video took too long to process. Try posting it again.");
  }
  if ((await db.ref(`users/${uid}/posts/${postId}`).get()).exists()) return;
  // Never sent (cancelled, failed, draft expired), or deleted since
  await bucket().deleteFiles({prefix: photos ? photoDir(uid, postId) : videoDir(uid, postId), force: true});
  if (!last) {
    await getFunctions().taskQueue("processPostVideo")
        .enqueue({uid, postId, cleanup: true, photos, last: true}, {scheduleDelaySeconds: cfg.UPLOAD_LINK_SECONDS});
  }
};

// Queued by the API: {postId} once the post is sent, {uid, postId, cleanup: true} when a video upload link
// is made, and {uid, postId, cleanup: true, photos: true} when photo upload links are made.
// 2 vCPUs encode a 60 s clip in well under a minute; one video per instance keeps memory predictable.
exports.processPostVideo = onTaskDispatched({
  region: "us-central1",
  memory: "2GiB",
  cpu: 2,
  concurrency: 1,
  maxInstances: 5,
  timeoutSeconds: 540,
  // Retries are spread over ~15 min, so one comes after the lease of a crashed run has run out
  retryConfig: {maxAttempts: 5, minBackoffSeconds: 60, maxBackoffSeconds: 600},
  rateLimits: {maxConcurrentDispatches: 5},
}, ({data}) => data.cleanup ? cleanUpDraft(data.uid, data.postId, data.photos === true, data.last === true) : processVideoPost(data.postId));

exports.processVideoPost = processVideoPost;
exports.cleanUpDraft = cleanUpDraft;
