// The safety check of Vibes, Echoes and replies. Runs against the emulators: `npm test` in functions/ (see test/run.js)
const ROOT = require("path").resolve(__dirname, "..");
process.env.JWT_SECRET_KEY = "test-secret";
process.env.FUNCTIONS_EMULATOR = "true";
const P = ROOT + "/node_modules/";
const admin = require(P + "firebase-admin");
admin.initializeApp({projectId: "demo-coins", storageBucket: "demo-coins.appspot.com", databaseURL: "http://127.0.0.1:9000?ns=demo-coins-default-rtdb"});
const express = require(P + "express"); const cookieParser = require(P + "cookie-parser"); const jwt = require(P + "jsonwebtoken");
const sharp = require(P + "sharp"); const {execFileSync} = require("child_process");
const assert = require("assert"); const db = admin.database(); const bucket = admin.storage().bucket();
console.error = () => {}; console.warn = () => {};
const queued = [];
const fns = require(require.resolve("firebase-admin/functions", {paths: [ROOT]}));
fns.getFunctions = () => ({taskQueue: (name) => ({enqueue: async (d) => queued.push({name, d})})});
const {gemini} = global;
const says = (verdict, more) => () => ({verdict, ...more});

(async () => {
  await db.ref().set(null);
  const app = express(); app.use(express.json()); app.use(cookieParser()); app.set("trust proxy", true);
  app.use("/api", require(ROOT + "/routes/posts")); app.use("/api", require(ROOT + "/routes/replies"));
  app.use("/api/echoes", require(ROOT + "/routes/echoes"));
  const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}/api`;
  // Every call comes from its own person unless one is named, so the 3-a-minute limit isn't hit
  let n = 0;
  const call = async (method, path, body, uid = `u${n++}`) => {
    await db.ref(`sessions/s_${uid}`).set({userId: uid, expiresAt: Date.now() + 1e9});
    const r = await fetch(base + path, {method, headers: {"content-type": "application/json", "cookie": `__session=s_${uid}`}, body: body ? JSON.stringify(body) : undefined});
    return {status: r.status, body: await r.json().catch(() => null)};
  };
  const val = async (p) => (await db.ref(p).get()).val();
  const vibe = {title: "My title", content: "what I wrote"};
  let r;

  // Vibes: refused ones are never saved and the writer is told why
  for (const [verdict, code] of [["THREAT", "REFUSED"], ["HATE", "REFUSED"], ["MINORS", "REFUSED"], ["PRIVATE_INFO", "REFUSED"], ["SELF_HARM", "CARE"]]) {
    gemini.answer = says(verdict); r = await call("POST", "/posts", vibe);
    assert.deepStrictEqual([r.status, r.body.code], [422, code], verdict); assert.ok(r.body.message.length > 20);
  }
  assert.match(r.body.message, /14416/);
  gemini.answer = () => ({promptFeedback: {blockReason: "PROHIBITED_CONTENT"}});
  r = await call("POST", "/posts", vibe); assert.strictEqual(r.body.code, "REFUSED", "refused by Gemini itself");
  // No answer, or nonsense: asked twice, then not posted
  for (const broken of [() => { throw new Error("down"); }, says("MAYBE"), says("toString")]) {
    gemini.answer = broken; gemini.asked.length = 0;
    r = await call("POST", "/posts", vibe); assert.deepStrictEqual([r.status, r.body.code], [503, "CHECK_FAILED"]); assert.strictEqual(gemini.asked.length, 2);
  }
  assert.strictEqual(await val("posts"), null, "nothing was posted");
  let tries = 0; gemini.answer = () => { if (!tries++) throw new Error("hiccup"); return {verdict: "ADULT", category: "Love"}; };
  r = await call("POST", "/posts", vibe); assert.strictEqual(r.status, 200);
  const [post] = Object.values(await val("posts")); assert.deepStrictEqual([post.isAdult, post.category], [true, "love"]);
  console.log("ok vibes");

  // Photos are looked at with the text, in one request
  gemini.answer = null; gemini.asked.length = 0;
  const draft = async (uid, p, v) => jwt.sign({u: uid, p, ...(v ? {v: 1} : {n: 2})}, "test-secret");
  const webp = await sharp({create: {width: 40, height: 30, channels: 3, background: "red"}}).webp().toBuffer();
  for (const i of [0, 1]) await bucket.file(`postPhotos/PH/ph1/${i}`).save(webp, {contentType: "image/webp", metadata: {metadata: {blur: "b"}}});
  r = await call("POST", "/posts", {...vibe, draft: await draft("PH", "ph1")}, "PH"); assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(gemini.asked.length, 1);
  const {contents: [{parts}], config} = gemini.asked[0];
  assert.deepStrictEqual(parts.map((p) => p.inlineData && p.inlineData.mimeType), ["image/webp", "image/webp", undefined]);
  assert.ok(Buffer.from(parts[0].inlineData.data, "base64").equals(webp)); assert.match(parts[2].text, /what I wrote/);
  assert.deepStrictEqual([config.mediaResolution, config.thinkingConfig.thinkingLevel], ["MEDIA_RESOLUTION_MEDIUM", "MINIMAL"]);
  console.log("ok photos");

  // Videos: frames are checked before the post goes live
  const {processVideoPost} = require(ROOT + "/bgTasks/postVideos");
  const mp4 = `${require("os").tmpdir()}/moderation-${process.pid}.mp4`;
  execFileSync(require(P + "ffmpeg-static"), ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=15:duration=30", "-pix_fmt", "yuv420p", mp4]);
  const video = async (uid, id) => {
    await db.ref(`users/${uid}/userDetail/publicKey`).set("k");
    await bucket.upload(mp4, {destination: `postVideos/${uid}/${id}/raw`});
    await db.ref(`pendingVideoPosts/${id}`).set({uid, post: {title: "clip", content: "c", isAdult: false}, profile: {title: "clip", isAdult: false}});
  };
  await Promise.all(["v1", "v2", "v3"].map((id) => video("V", id)));
  gemini.asked.length = 0; gemini.answer = says("ADULT"); await processVideoPost("v1");
  const frames = gemini.asked[0].contents[0].parts.filter((p) => p.inlineData);
  assert.strictEqual(frames.length, 5, "30 seconds: a frame every 6"); assert.strictEqual(new Set(frames.map((f) => f.inlineData.data)).size, 5);
  assert.deepStrictEqual([await val("posts/v1/isAdult"), await val("users/V/posts/v1/isAdult")], [true, true]);
  gemini.answer = says("HATE"); await processVideoPost("v2");
  assert.ok(!(await val("posts/v2")) && !(await val("pendingVideoPosts/v2"))); assert.match(await val("users/V/notification/videoFailed_v2/message"), /harasses/);
  gemini.answer = () => { throw new Error("down"); }; await assert.rejects(processVideoPost("v3"));
  assert.ok(!(await val("posts/v3"))); assert.ok(await val("pendingVideoPosts/v3"), "kept for the next try");
  gemini.answer = null; await processVideoPost("v3"); assert.ok(await val("posts/v3"));
  require("fs").unlinkSync(mp4);
  console.log("ok videos");

  // Replies
  await db.ref("posts/p1").set({chatId: jwt.sign("W", "test-secret"), timestamp: 1, title: "t", content: "hello"});
  const R = "/posts/p1/replies";
  gemini.answer = says("THREAT"); r = await call("POST", R, {text: "bad"}); assert.strictEqual(r.body.code, "REFUSED");
  gemini.answer = says("SELF_HARM"); r = await call("POST", R, {text: "sad"}); assert.strictEqual(r.body.code, "CARE");
  gemini.answer = () => { throw new Error("down"); }; r = await call("POST", R, {text: "hm"}); assert.strictEqual(r.status, 503);
  assert.ok(!(await val("replies/p1")) && !(await val("posts/p1/replyCount")));
  gemini.answer = says("ADULT"); r = await call("POST", R, {text: "spicy"}); assert.strictEqual(r.status, 200);
  gemini.answer = null; await call("POST", R, {text: "nice"});
  r = await call("GET", R + "?sort=new"); assert.deepStrictEqual(r.body.replies.map((x) => [x.text, x.adult]), [["nice", false], ["spicy", true]]);
  console.log("ok replies");

  // Echoes
  const {matchEchoes} = require(ROOT + "/bgTasks/cloudTasks");
  await db.ref("echoes/OLD").set({e1: {echo: "old", timestamp: 1, status: "completed"}, e2: {echo: "unchecked", timestamp: 2, status: "processing"}});
  const echo = async (text, uid) => {
    queued.length = 0; r = await call("POST", "/echoes/submitEcho", {echo: text}, uid); assert.strictEqual(r.status, 200);
    return queued[0].d;
  };
  const noted = () => queued.filter((q) => q.name === "processNotification").map((q) => q.d.type);
  let job = await echo("a killer chased me", "E1");
  gemini.answer = () => { throw new Error("down"); };
  await assert.rejects(matchEchoes.run({data: job, retryCount: 0}));
  assert.ok(!(await val(`echoFeed/${job.echoId}`))); assert.strictEqual(await val(`echoes/E1/${job.echoId}/status`), "processing", "still waiting");
  await matchEchoes.run({data: job, retryCount: 4}); assert.strictEqual(await val(`echoes/E1/${job.echoId}/status`), "failed");
  assert.ok(!(await val(`echoFeed/${job.echoId}`)), "never shared unchecked");
  assert.deepStrictEqual(Object.keys(await val("echoFeed")), ["e1"], "only checked echoes are copied from before");
  gemini.asked.length = 0;
  gemini.answer = says("ADULT", {matches: [{echoId: "e1", similarityScore: 70}, {echoId: "e1", similarityScore: 70}, {echoId: "ghost", similarityScore: 99}]});
  await matchEchoes.run({data: job}); assert.strictEqual(gemini.asked.length, 1, "check and matching are one request");
  assert.strictEqual(await val(`echoFeed/${job.echoId}/isAdult`), true); assert.strictEqual(await val(`echoes/E1/${job.echoId}/matchCount`), 1);

  // The 18+ mark goes along to whoever it matches
  const adultId = job.echoId; job = await echo("something else", "E2");
  gemini.answer = says("OK", {matches: [{echoId: adultId, similarityScore: 60}, {echoId: "e1", similarityScore: 20}]});
  await matchEchoes.run({data: job}); r = await call("GET", `/echoes/${job.echoId}`, null, "E2");
  assert.deepStrictEqual(r.body.matches.map((m) => [m.echoId, m.isAdult]), [[adultId, true]]); assert.strictEqual(r.body.code, undefined);

  // Not shared: kept for the writer, who is told why; it can't be rematched
  for (const [verdict, code] of [["SELF_HARM", "CARE"], ["THREAT", "REFUSED"]]) {
    job = await echo("dark", "E3"); gemini.answer = says(verdict); await matchEchoes.run({data: job});
    assert.ok(!(await val(`echoFeed/${job.echoId}`))); assert.deepStrictEqual(noted(), ["echoBlocked"]);
    r = await call("GET", `/echoes/${job.echoId}`, null, "E3"); assert.deepStrictEqual([r.body.status, r.body.code, r.body.matches], ["blocked", code, []]); assert.ok(r.body.message);
  }
  r = await call("POST", `/echoes/rematch/${job.echoId}`, null, "E4"); assert.strictEqual(r.status, 404);
  r = await call("POST", `/echoes/rematch/${job.echoId}`, null, "E3"); assert.deepStrictEqual([r.status, r.body.code], [403, "ECHO_NOT_SHARED"]);

  // Someone else's echo made Gemini refuse the whole request: this one is checked alone
  job = await echo("fine", "E5"); gemini.answer = (text) => /OTHER ECHOES/.test(text) ? {promptFeedback: {blockReason: "OTHER"}} : {verdict: "OK"};
  await matchEchoes.run({data: job}); assert.ok(await val(`echoFeed/${job.echoId}`));
  // Deleted while it was being checked: it doesn't come back
  job = await echo("gone", "E6"); gemini.answer = null; await db.ref("echoes/E6").remove();
  await matchEchoes.run({data: job}); assert.ok(!(await val(`echoFeed/${job.echoId}`)) && !(await val("echoes/E6")));
  console.log("ok echoes");

  server.close(); console.log("ALL PASSED"); process.exit(0);
})().catch((e) => { console.log("FAILED", e); process.exit(1); });
