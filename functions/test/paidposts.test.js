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
const fns = require(require.resolve("firebase-admin/functions", {paths: [ROOT]}));
fns.getFunctions = () => ({taskQueue: () => ({enqueue: async () => {}})});
const BLUR = "data:image/webp;base64,UklGRg==";
(async () => {
  await db.ref().set(null);
  await bucket.deleteFiles({prefix: "postPhotos/", force: true});
  const app = express(); app.set("trust proxy", true); app.use(express.json()); app.use(cookieParser());
  app.use("/api", require(ROOT + "/routes/posts"));
  app.use("/api/user", require(ROOT + "/routes/userOperation"));
  const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (method, path, body, uid) => {
    const r = await fetch(base + path, {method, headers: {"content-type": "application/json", "x-forwarded-for": `10.4.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`, cookie: `__session=s_${uid}`}, body: body ? JSON.stringify(body) : undefined});
    return {status: r.status, body: await r.json().catch(() => null)};
  };
  for (const u of ["W", "R", "S", "T"]) {
    await db.ref(`sessions/s_${u}`).set({userId: u, expiresAt: Date.now() + 1e9});
  }
  // Writer W has a 3-day Ritzz; reader R has 2 bonus + 5 earned coins; S has no Ritzz
  await db.ref("coins/W").set({bonus: 0, earned: 1, createdAt: 1, streak: {current: 3, longest: 3, lastDay: "2026-01-01"}});
  await db.ref("coins/R").set({bonus: 2, earned: 5, createdAt: 1, streak: {current: 0, longest: 0, lastDay: ""}});
  await db.ref("coins/S").set({bonus: 50, earned: 0, createdAt: 1, streak: {current: 0, longest: 0, lastDay: ""}});
  const text = "The whole street went silent for a minute and then every light went out, one building at a time, from the far end.";

  // Paid posts need the Ritzz
  let r = await call("POST", "/posts", {title: "Nope", content: text, price: 3}, "S");
  assert.strictEqual(r.status, 403); assert.strictEqual(r.body.code, "STREAK_REQUIRED");
  r = await call("POST", "/posts", {title: "Bad price", content: text, price: 4}, "T");
  assert.strictEqual(r.status, 400, "only listed prices");
  console.log("ok paid post rules");

  // Photos: upload links, then the post publishes them
  r = await call("POST", "/post-photos", {sizes: [1000, 1000], type: "image/webp"}, "W");
  assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.strictEqual(r.body.uploadUrls.length, 2);
  const {draft} = r.body;
  // Upload links are fixed to the declared size
  const tooBig = await fetch(r.body.uploadUrls[0], {method: "PUT", headers: {"content-range": "bytes 0-1999/2000"}, body: Buffer.alloc(2000)});
  console.log("emulator answer to an oversized upload:", tooBig.status);
  let big = await call("POST", "/post-photos", {sizes: [800 * 1024], type: "image/webp"}, "W");
  assert.strictEqual(big.status, 400, "photos over 700 KB refused before upload");
  big = await call("POST", "/post-photos", {sizes: [1, 1, 1, 1, 1], type: "image/webp"}, "W");
  assert.strictEqual(big.status, 400, "at most 4 photos");
  r = await call("POST", "/posts", {title: "Too soon", content: text, price: 3, draft, blur: BLUR}, "W");
  assert.strictEqual(r.status, 409, "photos not uploaded yet");
  const postId = JSON.parse(Buffer.from(draft.split(".")[1], "base64url")).p;
  await Promise.all([0, 1].map((i) => bucket.file(`postPhotos/W/${postId}/${i}`).save(Buffer.alloc(1000, 7), {contentType: "image/webp"})));
  r = await call("POST", "/posts", {title: "What I saw at 3am", content: text, price: 3, draft, blur: BLUR}, "W");
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));

  const post = (await db.ref(`posts/${postId}`).get()).val();
  assert.strictEqual(post.price, 3); assert.strictEqual(post.photos, 2); assert.strictEqual(post.blur, BLUR);
  assert.ok(post.content.length < text.length && post.content.endsWith("…"), "only a preview in posts/");
  assert.ok(!post.photoUrls, "paid photo links are not in posts/");
  const paid = (await db.ref(`postPaid/${postId}`).get()).val();
  assert.strictEqual(paid.content, text); assert.strictEqual(paid.author, "W"); assert.strictEqual(paid.photoUrls.length, 2);
  const img = await fetch(paid.photoUrls[0]); assert.strictEqual(img.status, 200, "token link downloads"); assert.strictEqual((await img.arrayBuffer()).byteLength, 1000);
  r = await call("POST", "/posts", {title: "Again", content: text, draft, blur: BLUR}, "W");
  assert.strictEqual(r.status, 409, "a draft makes one post only");
  console.log("ok photos published, paid text kept out of posts/");

  // Feed card and public post page show the preview only
  r = await call("GET", "/posts", null, "R");
  const card = r.body.postsData.find((p) => p.id === postId);
  assert.strictEqual(card.price, 3); assert.strictEqual(card.cover, BLUR); assert.strictEqual(card.photos, 2);
  r = await call("GET", `/posts/${postId}`, null, "R");
  assert.ok(!r.body.content.includes("far end")); assert.ok(!JSON.stringify(r.body).includes("token="));
  r = await call("GET", `/posts/${postId}/paid`, null, "R"); assert.strictEqual(r.status, 402);
  r = await call("GET", `/posts/${postId}/paid`, null, "W"); assert.strictEqual(r.status, 200, "writer reads own post");
  assert.strictEqual(r.body.content, text);
  console.log("ok locked for readers, open for writer");

  // Unlock: bonus coins first, writer paid in kind, ledger on both sides
  const before = (await db.ref("coins/W").get()).val();
  const [u1, u2] = await Promise.all([call("POST", `/posts/${postId}/unlock`, null, "R"), call("POST", `/posts/${postId}/unlock`, null, "R")]);
  const okOnes = [u1, u2].filter((x) => x.status === 200);
  assert.ok(okOnes.length >= 1, JSON.stringify([u1, u2]));
  assert.strictEqual(okOnes[0].body.content, text); assert.strictEqual(okOnes[0].body.photoUrls.length, 2);
  const rw = (await db.ref("coins/R").get()).val();
  assert.strictEqual(rw.bonus, 0); assert.strictEqual(rw.earned, 4, "charged once even with two taps");
  const ww = (await db.ref("coins/W").get()).val();
  assert.strictEqual(ww.bonus, before.bonus + 2); assert.strictEqual(ww.earned, before.earned + 1, "writer gets 2 bonus + 1 earned");
  assert.strictEqual((await db.ref(`posts/${postId}/unlocks`).get()).val(), 1);
  assert.ok((await db.ref(`unlocks/${postId}/R`).get()).val() > 0);
  const lr = Object.values((await db.ref("coinLedger/R").get()).val()); assert.strictEqual(lr.length, 1); assert.strictEqual(lr[0].type, "post_unlock"); assert.strictEqual(lr[0].amount, -3);
  const lw = Object.values((await db.ref("coinLedger/W").get()).val()).filter((e) => e.type === "post_sale");
  assert.strictEqual(lw.length, 1); assert.strictEqual(lw[0].amount, 3);
  r = await call("POST", `/posts/${postId}/unlock`, null, "R"); assert.strictEqual(r.status, 200, "unlocking again is free");
  assert.strictEqual((await db.ref("coins/R/earned").get()).val(), 4);
  r = await call("GET", `/posts/${postId}/paid`, null, "R"); assert.strictEqual(r.status, 200);
  console.log("ok unlock charges once, pays writer, records both sides");

  // Not enough coins: nothing charged, claim freed
  await db.ref("coins/S").update({bonus: 1});
  r = await call("POST", `/posts/${postId}/unlock`, null, "S");
  assert.strictEqual(r.status, 402); assert.strictEqual((await db.ref("coins/S/bonus").get()).val(), 1);
  assert.ok(!(await db.ref(`unlocks/${postId}/S`).get()).exists(), "claim removed");
  // Blocked readers can't pay the writer
  await db.ref("blocks/W/S").set(1); await db.ref("coins/S").update({bonus: 50});
  r = await call("POST", `/posts/${postId}/unlock`, null, "S"); assert.strictEqual(r.status, 403);
  console.log("ok no coins / blocked");

  // Free post with photos keeps its links in the post; text-only free posts are unchanged
  r = await call("POST", "/post-photos", {sizes: [500], type: "image/jpeg"}, "T");
  const freeId = JSON.parse(Buffer.from(r.body.draft.split(".")[1], "base64url")).p;
  await bucket.file(`postPhotos/T/${freeId}/0`).save(Buffer.alloc(500, 1), {contentType: "image/jpeg"});
  r = await call("POST", "/posts", {title: "Free one", content: "hello there friends", draft: r.body.draft, blur: BLUR}, "T");
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const free = (await db.ref(`posts/${freeId}`).get()).val();
  assert.strictEqual(free.photoUrls.length, 1); assert.ok(!free.price); assert.strictEqual(free.content, "hello there friends");
  assert.ok(!(await db.ref(`postPaid/${freeId}`).get()).exists());
  r = await call("POST", "/posts", {title: "No draft", content: "plain text post", blur: BLUR}, "T");
  assert.strictEqual(r.status, 400, "blur only with photos");
  console.log("ok free photo post");

  // Deleting removes post, paid content, unlocks and photos
  r = await call("DELETE", `/user/posts/${postId}`, null, "W"); assert.strictEqual(r.status, 200);
  for (const p of [`posts/${postId}`, `postPaid/${postId}`, `unlocks/${postId}`, `users/W/posts/${postId}`]) {
    assert.ok(!(await db.ref(p).get()).exists(), p + " removed");
  }
  assert.strictEqual((await bucket.getFiles({prefix: `postPhotos/W/${postId}/`}))[0].length, 0, "photos removed");
  console.log("ok delete");

  server.close();
  console.log("ALL PASSED");
  process.exit(0);
})().catch((e) => {
  console.log("FAILED", e);
  process.exit(1);
});
