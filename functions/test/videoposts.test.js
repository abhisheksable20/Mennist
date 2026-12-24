// Runs against the Firebase emulators: `npm test` in functions/ (see test/run.js)
const ROOT = require("path").resolve(__dirname, "..");
process.env.JWT_SECRET_KEY = "test-secret";
process.env.FUNCTIONS_EMULATOR = "true";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
process.env.GEMINI_API_KEY = "x";
const P = ROOT + "/node_modules/";
const admin = require(P + "firebase-admin");
admin.initializeApp({projectId: "demo-coins", storageBucket: "demo-coins.appspot.com", databaseURL: "http://127.0.0.1:9000?ns=demo-coins-default-rtdb"});
const express = require(P + "express"); const cookieParser = require(P + "cookie-parser");
const assert = require("assert"); const db = admin.database(); const bucket = admin.storage().bucket(); console.error = () => {};
const {execFileSync} = require("child_process");
const fs = require("fs"); const os = require("os"); const path = require("path");
const FFMPEG = require(P + "ffmpeg-static");
// Every queued task is kept, so the test runs it the way Cloud Tasks would
const tasks = [];
const fns = require(require.resolve("firebase-admin/functions", {paths: [ROOT]}));
fns.getFunctions = () => ({taskQueue: (name) => ({enqueue: async (data, opts) => tasks.push({name, data, opts})})});
const {processVideoPost, cleanUpDraft} = require(ROOT + "/bgTasks/postVideos");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vt-"));
// Make a test clip with ffmpeg (colour bars + a tone), like a phone recording
const clip = (name, args) => {
  const out = path.join(tmp, name);
  execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args, out]);
  return fs.readFileSync(out);
};
const probe = (bytes) => {
  const f = path.join(tmp, "probe-" + Math.random());
  fs.writeFileSync(f, bytes);
  try {
    execFileSync(FFMPEG, ["-hide_banner", "-i", f], {stdio: "pipe"});
  } catch (e) {
    return String(e.stderr);
  }
};
const src = (size, seconds, rate = 30) => ["-f", "lavfi", "-i", `testsrc2=size=${size}:rate=${rate}:duration=${seconds}`,
  "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`];

(async () => {
  await db.ref().set(null);
  await bucket.deleteFiles({prefix: "postVideos/", force: true});
  const app = express(); app.set("trust proxy", true); app.use(express.json()); app.use(cookieParser());
  app.use("/api", require(ROOT + "/routes/posts"));
  app.use("/api/user", require(ROOT + "/routes/userOperation"));
  const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (method, p, body, uid) => {
    const r = await fetch(base + p, {method, headers: {"content-type": "application/json", "x-forwarded-for": `10.5.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`, cookie: `__session=s_${uid}`}, body: body ? JSON.stringify(body) : undefined});
    return {status: r.status, body: await r.json().catch(() => null)};
  };
  // Each case posts as its own writer, so the per-user post limits don't get in the way
  let W = "W0";
  let writers = 0;
  const nextWriter = async () => {
    W = `W${++writers}`;
    await db.ref(`sessions/s_${W}`).set({userId: W, expiresAt: Date.now() + 1e9});
    await db.ref(`users/${W}/userDetail/publicKey`).set(`key-${W}`);
    await db.ref(`coins/${W}`).set({bonus: 0, earned: 1, createdAt: 1, streak: {current: 3, longest: 3, lastDay: "2026-01-01"}});
  };
  await db.ref("sessions/s_R").set({userId: "R", expiresAt: Date.now() + 1e9});
  const text = "Filmed this on the way home, the whole sky turned orange for about a minute.";
  const draftId = (draft) => JSON.parse(Buffer.from(draft.split(".")[1], "base64url")).p;
  const newDraft = async (bytes) => {
    await nextWriter();
    const r = await call("POST", "/post-video", {size: bytes.length}, W);
    assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.ok(r.body.uploadUrl);
    const postId = draftId(r.body.draft);
    const cleanup = tasks.pop();
    assert.deepStrictEqual(cleanup.data, {uid: W, postId, cleanup: true, photos: false}); assert.ok(cleanup.opts.scheduleDelaySeconds >= 3600);
    return {draft: r.body.draft, postId, upload: () => bucket.file(`postVideos/${W}/${postId}/raw`).save(bytes)};
  };
  const runQueued = async () => {
    const t = tasks.splice(0);
    assert.ok(t.length, "a task was queued");
    for (const {name, data} of t) {
      assert.strictEqual(name, "processPostVideo");
      await processVideoPost(data.postId);
    }
  };

  // Limits are checked before any upload
  let r = await call("POST", "/post-video", {size: 200 * 1024 * 1024 + 1}, "R");
  assert.strictEqual(r.status, 400, "over 200 MB refused before upload");
  r = await call("POST", "/post-video", {size: 1000}, "nobody");
  assert.strictEqual(r.status, 401);
  console.log("ok size limit and login checked before upload");

  // A 1080x1920 portrait phone clip at a high bitrate, with location metadata: made 720x1280
  const phone = clip("phone.mp4", [...src("1080x1920", 4), "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "12M",
    "-c:a", "aac", "-metadata", "location=+19.0760+072.8777/", "-shortest"]);
  let v = await newDraft(phone);
  r = await call("POST", "/posts", {title: "Orange sky", content: text, draft: v.draft}, W);
  assert.strictEqual(r.status, 409, "post refused until the upload is finished");
  await v.upload();
  r = await call("POST", "/posts", {title: "Orange sky", content: text, draft: v.draft}, W);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.strictEqual(r.body.processing, true);
  assert.ok(!(await db.ref(`posts/${v.postId}`).get()).exists(), "not public until the video is ready");
  assert.strictEqual(r.body.coins, null, "no streak until the video is live");
  assert.strictEqual((await db.ref(`coins/${W}/streak/lastDay`).get()).val(), "2026-01-01");
  r = await call("POST", "/posts", {title: "Again", content: text, draft: v.draft}, W);
  assert.strictEqual(r.status, 409, "a draft makes one post only");
  const started = Date.now();
  await runQueued();
  const took = Date.now() - started;
  let post = (await db.ref(`posts/${v.postId}`).get()).val();
  assert.ok(post, "published"); assert.strictEqual(post.title, "Orange sky");
  assert.notStrictEqual((await db.ref(`coins/${W}/streak/lastDay`).get()).val(), "2026-01-01", "streak counted once live");
  assert.strictEqual(post.video.w, 720); assert.strictEqual(post.video.h, 1280); assert.strictEqual(post.video.seconds, 4);
  const file = await fetch(post.video.url); assert.strictEqual(file.status, 200);
  assert.strictEqual(file.headers.get("content-type"), "video/mp4");
  const out = Buffer.from(await file.arrayBuffer());
  const info = probe(out);
  assert.ok(/Video: h264/.test(info) && /720x1280/.test(info) && /Audio: aac/.test(info), info);
  assert.ok(!/location/i.test(info), "location metadata removed");
  assert.ok(out.length < phone.length / 3, `compressed ${phone.length} -> ${out.length}`);
  assert.ok(out.indexOf("moov") < out.indexOf("mdat"), "faststart: plays before fully downloaded");
  assert.strictEqual((await fetch(post.video.poster)).headers.get("content-type"), "image/webp");
  assert.deepStrictEqual((await bucket.getFiles({prefix: `postVideos/${W}/${v.postId}/`}))[0].map((f) => f.name.split("/").pop()).sort(),
      ["poster.webp", "video.mp4"], "original deleted");
  assert.ok(!(await db.ref(`pendingVideoPosts/${v.postId}`).get()).exists());
  assert.strictEqual((await db.ref(`users/${W}/posts/${v.postId}/video`).get()).val(), true);
  assert.strictEqual((await db.ref(`users/${W}/notification/videoReady_${v.postId}/type`).get()).val(), "videoReady");
  r = await call("GET", "/posts", null, "R");
  const card = r.body.postsData.find((p) => p.id === v.postId);
  assert.strictEqual(card.video, 4); assert.strictEqual(card.cover, post.video.poster);
  console.log(`ok portrait clip -> 720x1280 H.264 in ${took} ms, ${Math.round(phone.length / 1024)} KB -> ${Math.round(out.length / 1024)} KB`);

  // A small web-ready MP4 is only repackaged
  const small = clip("small.mp4", [...src("640x360", 3), "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "800k",
    "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"]);
  v = await newDraft(small);
  await v.upload();
  r = await call("POST", "/posts", {title: "Small one", content: text, draft: v.draft}, W);
  assert.strictEqual(r.status, 200);
  await runQueued();
  post = (await db.ref(`posts/${v.postId}`).get()).val();
  assert.strictEqual(post.video.w, 640); assert.strictEqual(post.video.h, 360);
  console.log("ok small MP4 kept as is");

  // A sideways phone recording (rotation flag) comes out upright
  const sideways = clip("sideways.mp4", ["-display_rotation", "90", "-i", path.join(tmp, "small.mp4"), "-c", "copy"]);
  v = await newDraft(sideways);
  await v.upload();
  await call("POST", "/posts", {title: "Sideways", content: text, draft: v.draft}, W);
  await runQueued();
  post = (await db.ref(`posts/${v.postId}`).get()).val();
  assert.strictEqual(post.video.w, 360); assert.strictEqual(post.video.h, 640, "turned upright");
  console.log("ok rotated video turned upright");

  // Paid: readers see a blurred frame only; the link is in postPaid
  v = await newDraft(small);
  await v.upload();
  r = await call("POST", "/posts", {title: "Paid clip", content: text, price: 3, draft: v.draft}, W);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  await runQueued();
  post = (await db.ref(`posts/${v.postId}`).get()).val();
  assert.ok(!post.video.url && !post.video.poster, "no links in the public post");
  assert.ok(/^data:image\/webp;base64,/.test(post.blur) && post.blur.length < 1000);
  r = await call("GET", `/posts/${v.postId}`, null, "R"); assert.ok(!JSON.stringify(r.body).includes("token="));
  r = await call("GET", `/posts/${v.postId}/paid`, null, "R"); assert.strictEqual(r.status, 402);
  r = await call("GET", `/posts/${v.postId}/paid`, null, W); assert.strictEqual(r.status, 200);
  assert.ok(r.body.video.url && r.body.video.poster); assert.strictEqual(r.body.content, text);
  console.log("ok paid video locked behind unlock");

  // Too long: dropped, files removed, writer told
  const long = clip("long.mp4", [...src("160x120", 65, 10), "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest"]);
  v = await newDraft(long);
  await v.upload();
  r = await call("POST", "/posts", {title: "Too long", content: text, draft: v.draft}, W);
  assert.strictEqual(r.status, 200);
  await runQueued();
  assert.ok(!(await db.ref(`posts/${v.postId}`).get()).exists());
  assert.ok(!(await db.ref(`pendingVideoPosts/${v.postId}`).get()).exists());
  assert.strictEqual((await bucket.getFiles({prefix: `postVideos/${W}/${v.postId}/`}))[0].length, 0);
  const n = (await db.ref(`users/${W}/notification/videoFailed_${v.postId}`).get()).val();
  assert.ok(/60 seconds/.test(n.message), n.message);
  assert.strictEqual((await db.ref(`coins/${W}/streak/lastDay`).get()).val(), "2026-01-01", "a refused video never counts");
  console.log("ok over 60 s refused on the server");

  // Not a video: a photo, a renamed file, playlists that would make ffmpeg fetch a URL or read a server
  // file, audio with cover art, and frames bigger than 4K
  const notVideos = [
    clip("still.jpg", ["-f", "lavfi", "-i", "testsrc2=size=320x240", "-frames:v", "1"]),
    Buffer.from("<html>nope</html>"),
    Buffer.from("#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:10.0,\nhttp://169.254.169.254/computeMetadata/v1/\n#EXT-X-ENDLIST\n"),
    Buffer.from("ffconcat version 1.0\nfile /etc/hostname\n"),
    clip("cover.mp4", ["-f", "lavfi", "-i", "sine=duration=3", "-i", path.join(tmp, "still.jpg"), "-map", "0", "-map", "1",
      "-c:a", "aac", "-c:v", "mjpeg", "-disposition:v", "attached_pic"]),
    clip("wide.mp4", ["-f", "lavfi", "-i", "color=size=4400x64:duration=1", "-c:v", "libx264", "-preset", "ultrafast"]),
  ];
  for (const bytes of notVideos) {
    v = await newDraft(bytes);
    await v.upload();
    await call("POST", "/posts", {title: "Not a video", content: text, draft: v.draft}, W);
    await runQueued();
    assert.ok(!(await db.ref(`posts/${v.postId}`).get()).exists());
    assert.ok((await db.ref(`users/${W}/notification/videoFailed_${v.postId}`).get()).exists());
  }
  console.log("ok non-videos refused");

  // The same draft sent twice at once makes one post; Cloud Tasks delivering the task twice
  // processes it once and keeps the published video
  v = await newDraft(small);
  await v.upload();
  const both = await Promise.all([1, 2].map(() => call("POST", "/posts", {title: "Twice", content: text, draft: v.draft}, W)));
  assert.deepStrictEqual(both.map((x) => x.status).sort(), [200, 409], JSON.stringify(both));
  assert.strictEqual(tasks.length, 1, "queued once");
  tasks.splice(0);
  const runs = await Promise.allSettled([processVideoPost(v.postId), processVideoPost(v.postId)]);
  assert.deepStrictEqual(runs.map((x) => x.status).sort(), ["fulfilled", "rejected"], "the second run waits (Cloud Tasks retries it)");
  await processVideoPost(v.postId); // the retry: nothing left to do
  post = (await db.ref(`posts/${v.postId}`).get()).val();
  assert.strictEqual((await fetch(post.video.url)).status, 200, "published video still there");
  assert.ok(!(await db.ref(`users/${W}/notification/videoFailed_${v.postId}`).get()).exists());
  console.log("ok duplicate posts and duplicate tasks handled");

  // A WebM recorded by streaming (browser MediaRecorder) has no length in its header: accepted,
  // and the length is read from the MP4 that's made
  const streamed = execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", ...src("320x240", 3), "-c:v", "libvpx",
    "-deadline", "realtime", "-c:a", "libopus", "-shortest", "-f", "webm", "pipe:1"], {maxBuffer: 64 * 1024 * 1024});
  assert.ok(/Duration: N\/A/.test(probe(streamed)), "test clip really has no length");
  v = await newDraft(streamed);
  await v.upload();
  await call("POST", "/posts", {title: "Streamed", content: text, draft: v.draft}, W);
  await runQueued();
  post = (await db.ref(`posts/${v.postId}`).get()).val();
  assert.ok(post, "published"); assert.strictEqual(post.video.seconds, 3);
  console.log("ok WebM without a length accepted");

  // The account is deleted while its video is being made: nothing is published and no
  // notification brings back a users/{uid} node
  for (const bytes of [small, Buffer.from("not a video")]) {
    v = await newDraft(bytes);
    await v.upload();
    await call("POST", "/posts", {title: "Gone", content: text, draft: v.draft}, W);
    await db.ref(`users/${W}`).remove(); // deleteUserData ran after the post was sent
    await runQueued();
    assert.ok(!(await db.ref(`posts/${v.postId}`).get()).exists());
    assert.ok(!(await db.ref(`users/${W}`).get()).exists(), "deleted account not recreated");
    assert.ok(!(await db.ref(`pendingVideoPosts/${v.postId}`).get()).exists());
    assert.strictEqual((await bucket.getFiles({prefix: `postVideos/${W}/${v.postId}/`}))[0].length, 0);
  }
  console.log("ok deleted account's video not published");

  // Cleanup: an original never posted is deleted; a post stuck processing is dropped
  v = await newDraft(small);
  await v.upload();
  await cleanUpDraft(W, v.postId);
  assert.strictEqual((await bucket.getFiles({prefix: `postVideos/${W}/${v.postId}/`}))[0].length, 0, "unposted original deleted");
  // Its link still works for a week: checked once more after that, then never again
  const sweep = tasks.pop();
  assert.ok(sweep.data.last && sweep.opts.scheduleDelaySeconds >= 7 * 86400);
  await v.upload();
  const left = tasks.length;
  await cleanUpDraft(W, v.postId, sweep.data.photos, true);
  assert.strictEqual((await bucket.getFiles({prefix: `postVideos/${W}/${v.postId}/`}))[0].length, 0, "late upload deleted");
  assert.strictEqual(tasks.length, left, "not queued again");
  v = await newDraft(small);
  await v.upload();
  await call("POST", "/posts", {title: "Stuck", content: text, draft: v.draft}, W);
  tasks.splice(0); // every processing attempt failed
  await cleanUpDraft(W, v.postId);
  assert.ok(!(await db.ref(`pendingVideoPosts/${v.postId}`).get()).exists());
  assert.ok((await db.ref(`users/${W}/notification/videoFailed_${v.postId}`).get()).exists());
  assert.strictEqual((await bucket.getFiles({prefix: `postVideos/${W}/${v.postId}/`}))[0].length, 0);
  console.log("ok cleanup");

  // Deleting a video post removes its video and poster
  v = await newDraft(small);
  await v.upload();
  await call("POST", "/posts", {title: "Delete me", content: text, draft: v.draft}, W);
  await runQueued();
  const gone = (await db.ref(`posts/${v.postId}/video/url`).get()).val();
  r = await call("DELETE", `/user/posts/${v.postId}`, null, W);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual((await bucket.getFiles({prefix: `postVideos/${W}/${v.postId}/`}))[0].length, 0, "video files deleted");
  assert.notStrictEqual((await fetch(gone)).status, 200, "old link stops working");
  console.log("ok deleting a post deletes its video");

  // Deleting a profile removes its videos and drops a video post still being processed
  v = await newDraft(small);
  await v.upload();
  await call("POST", "/posts", {title: "Still processing", content: text, draft: v.draft}, W);
  tasks.splice(0);
  const cloudTasks = require(ROOT + "/bgTasks/cloudTasks");
  await cloudTasks.deleteUserData.run({data: {userId: W, sessionId: `s_${W}`}});
  assert.ok(!(await db.ref(`pendingVideoPosts/${v.postId}`).get()).exists(), "pending post dropped");
  assert.strictEqual((await bucket.getFiles({prefix: `postVideos/${W}/`}))[0].length, 0, "all their videos deleted");
  await processVideoPost(v.postId); // a task already queued finds nothing to do
  assert.ok(!(await db.ref(`posts/${v.postId}`).get()).exists());
  console.log("ok deleting a profile deletes its videos");

  server.close();
  fs.rmSync(tmp, {recursive: true, force: true});
  console.log("ALL PASSED");
  process.exit(0);
})().catch((e) => {
  console.log("FAILED", e);
  process.exit(1);
});
