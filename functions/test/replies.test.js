// Runs against the Firebase emulators: `npm test` in functions/ (see test/run.js)
const ROOT = require("path").resolve(__dirname, "..");
process.env.JWT_SECRET_KEY = "test-secret";
process.env.FUNCTIONS_EMULATOR = "true";
const P = ROOT + "/node_modules/";
const admin = require(P + "firebase-admin");
admin.initializeApp({projectId: "demo-coins", storageBucket: "demo-coins.appspot.com", databaseURL: "http://127.0.0.1:9000?ns=demo-coins-default-rtdb"});
const express = require(P + "express"); const cookieParser = require(P + "cookie-parser"); const jwt = require(P + "jsonwebtoken");
const assert = require("assert"); const db = admin.database();
const queued = [];
const fns = require(require.resolve("firebase-admin/functions", {paths: [ROOT]}));
fns.getFunctions = () => ({taskQueue: () => ({enqueue: async (d) => queued.push(d)})});
admin.storage().bucket().constructor.prototype.deleteFiles = async () => {}; // no files in this suite
(async () => {
  await db.ref().set(null);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.set("trust proxy", true);
  app.use("/api", require(ROOT + "/routes/posts")); app.use("/api", require(ROOT + "/routes/replies"));
  app.use("/api/user", require(ROOT + "/routes/userOperation"));
  app.use((err, req, res, next) => res.status(err.statusCode || 500).send({message: String(err.message || err)}));
  const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (method, path, body, uid) => {
    const r = await fetch(base + path, {method, headers: {"content-type": "application/json", "cookie": `__session=s_${uid}`}, body: body ? JSON.stringify(body) : undefined});
    return {status: r.status, body: await r.json().catch(() => null)};
  };
  const chat = (u) => jwt.sign(u, "test-secret");
  const val = async (p) => (await db.ref(p).get()).val();
  for (const u of ["W", "A", "B", "C", "D"]) await db.ref(`sessions/s_${u}`).set({userId: u, expiresAt: Date.now() + 1e9});
  await db.ref("posts/p1").set({chatId: chat("W"), timestamp: 1, title: "t", content: "hello"});
  await db.ref("users/W/posts/p1").set({timestamp: 1});
  const R = "/posts/p1/replies";

  // Writing
  let r = await call("POST", R, {text: "   "}, "A"); assert.strictEqual(r.status, 400);
  r = await call("POST", R, {text: "x".repeat(301)}, "A"); assert.strictEqual(r.status, 400);
  r = await call("POST", "/posts/nope/replies", {text: "hi"}, "A"); assert.strictEqual(r.status, 404);
  assert.ok(!(await val("posts/nope")), "no junk post");
  assert.strictEqual((await call("POST", R, {text: "hi"}, "nobody")).status, 401);
  r = await call("POST", R, {text: "  same here  "}, "A"); assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const a1 = r.body.id; assert.strictEqual(r.body.text, "same here"); assert.ok(r.body.mine && !r.body.poster);
  assert.ok(!JSON.stringify(r.body).includes("\"uid\""));
  assert.deepStrictEqual(queued.map((q) => [q.type, q.userId]), [["reply", "W"]]);
  queued.length = 0;
  r = await call("POST", R, {text: "how?", parent: a1}, "W"); const w1 = r.body.id; assert.ok(r.body.poster);
  assert.deepStrictEqual(queued.map((q) => [q.type, q.userId]), [["answer", "A"]], "the writer isn't told about their own reply");
  queued.length = 0;
  r = await call("POST", R, {text: "me too", parent: a1, to: w1}, "B"); const b1 = r.body.id;
  assert.deepStrictEqual(queued.map((q) => [q.type, q.userId]), [["answer", "W"]], "one notification, not two");
  r = await call("POST", R, {text: "deeper", parent: w1}, "B"); assert.strictEqual(r.status, 404, "only one level deep");
  assert.strictEqual(await val("posts/p1/replyCount"), 3);
  console.log("ok write, answer, notify");

  // Likes: many taps at once count once
  await Promise.all([1, 2, 3, 4].map(() => call("PUT", `${R}/${b1}/like`, {on: true, parent: a1}, "C")));
  assert.strictEqual(await val(`replies/p1/${a1}/kids/${b1}/likes`), 1);
  await Promise.all([1, 2, 3].map(() => call("PUT", `${R}/${b1}/like`, {on: false, parent: a1}, "C")));
  assert.strictEqual(await val(`replies/p1/${a1}/kids/${b1}/likes`), 0);
  await call("PUT", `${R}/${a1}/like`, {on: true}, "C");
  assert.strictEqual((await call("PUT", `${R}/nope/like`, {on: true}, "C")).status, 404);
  console.log("ok likes count once");

  // Reading
  r = await call("GET", R, null, "C");
  assert.strictEqual(r.body.replies.length, 1); const t = r.body.replies[0];
  assert.deepStrictEqual(Object.keys(r.body.avatars).sort(), [chat("A"), chat("B"), chat("W")].sort(), "one avatar per person");
  assert.ok(t.liked && !t.mine && t.likes === 1 && t.chatId === chat("A"));
  assert.deepStrictEqual(t.answers.map((k) => [k.text, k.poster]), [["how?", true], ["me too", false]]);
  // Pages: 15 threads at a time, both sorts, none missing or twice
  const bulk = {};
  for (let i = 0; i < 40; i++) bulk[`z${String(i).padStart(2, "0")}`] = {uid: "D", text: `n${i}`, at: i, likes: i % 4};
  await db.ref("replies/p1").update(bulk);
  for (const sort of ["top", "new"]) {
    const seen = []; let next = null;
    do {
      r = await call("GET", `${R}?sort=${sort}${next ? `&before=${next.before}&likes=${next.likes}` : ""}`, null, "C");
      seen.push(...r.body.replies); next = r.body.next;
    } while (next);
    assert.strictEqual(seen.length, 41); assert.strictEqual(new Set(seen.map((x) => x.id)).size, 41, sort);
    if (sort === "top") seen.forEach((x, i) => assert.ok(!i || x.likes <= seen[i - 1].likes));
    else assert.strictEqual(seen[0].text, "n39");
  }
  await db.ref("replies/p1").update(Object.fromEntries(Object.keys(bulk).map((k) => [k, null])));
  console.log("ok pages in both orders");

  // Reports hide after 3 people; one person counts once
  for (const u of ["C", "C", "D"]) await call("POST", `${R}/${b1}/report`, {reason: "spam spam", parent: a1}, u);
  assert.strictEqual(await val(`replies/p1/${a1}/kids/${b1}/reports`), 2);
  assert.strictEqual((await call("POST", `${R}/${b1}/report`, {reason: "spam", parent: a1}, "B")).status, 404, "not your own");
  await call("POST", `${R}/${b1}/report`, {reason: "spam spam", parent: a1}, "A");
  r = await call("GET", R, null, "C"); assert.strictEqual(r.body.replies[0].answers[1].hidden, true);
  assert.strictEqual(await val(`reports/replies/p1/${b1}/C/userUniqueId`), "B");
  console.log("ok reports");

  // Blocking works both ways: you don't see them, they can't reply to you
  await db.ref("blocks/C/B").set(1); await db.ref("blocks/W/D").set(1); await db.ref("blocks/A/C").set(1);
  r = await call("GET", R, null, "C"); assert.strictEqual(r.body.replies[0].answers.length, 1);
  assert.strictEqual((await call("POST", R, {text: "hey"}, "D")).status, 403);
  assert.strictEqual((await call("POST", R, {text: "hey", parent: a1}, "C")).status, 403);
  console.log("ok blocks");

  // Off: only the writer decides; replies come back when it's on again
  assert.strictEqual((await call("PUT", "/posts/p1/replies-off", {off: true}, "A")).status, 404);
  assert.strictEqual((await call("PUT", "/posts/p1/replies-off", {off: true}, "W")).status, 200);
  r = await call("GET", R, null, "C"); assert.strictEqual(r.body.replies.length, 0);
  r = await call("POST", R, {text: "hey"}, "B"); assert.strictEqual(r.body.code, "REPLIES_OFF");
  await call("PUT", "/posts/p1/replies-off", {off: false}, "W");
  r = await call("GET", R, null, "C"); assert.strictEqual(r.body.replies.length, 1);
  r = await call("POST", "/posts", {title: "quiet one", content: "please no replies", repliesOff: true}, "A"); assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(Object.values(await val("posts")).find((p) => p.title === "quiet one").repliesOff, true);
  console.log("ok turned off by the writer");

  // Paid: replies only for the writer and people who unlocked it
  await db.ref("posts/paid").set({chatId: chat("W"), timestamp: 1, price: 3});
  assert.strictEqual((await call("GET", "/posts/paid/replies", null, "B")).status, 402);
  assert.strictEqual((await call("POST", "/posts/paid/replies", {text: "spoiler"}, "B")).status, 402);
  await db.ref("unlocks/paid/B").set(5);
  assert.strictEqual((await call("GET", "/posts/paid/replies", null, "B")).status, 200);
  assert.strictEqual((await call("GET", "/posts/paid/replies", null, "W")).status, 200);
  console.log("ok paid posts keep their replies locked");

  // Removing: strangers can't; a reply with answers keeps its place; twice at once counts once
  assert.strictEqual((await call("DELETE", `${R}/${a1}`, null, "B")).status, 404);
  await Promise.all([call("DELETE", `${R}/${a1}`, null, "A"), call("DELETE", `${R}/${a1}`, null, "A")]);
  assert.strictEqual(await val("posts/p1/replyCount"), 2);
  r = await call("GET", R, null, "W"); assert.ok(r.body.replies[0].removed && !r.body.replies[0].text); assert.strictEqual(r.body.replies[0].answers.length, 2);
  assert.ok(!(await val("users/A/replies")));
  assert.strictEqual((await call("DELETE", `${R}/${b1}?parent=${a1}`, null, "W")).status, 200, "the Vibe's writer can remove any reply");
  assert.strictEqual(await val("posts/p1/replyCount"), 1);
  console.log("ok remove");

  // The post is deleted while a reply is being saved: no empty post comes back
  const proto = Object.getPrototypeOf(db.ref());
  const before = (name, run) => { // run something just before the route's next write
    const real = proto[name];
    proto[name] = async function(...a) { proto[name] = real; await run(); return real.apply(this, a); };
  };
  await db.ref("posts/p9").set({chatId: chat("W"), timestamp: 1});
  before("update", () => db.ref("posts/p9").remove());
  assert.strictEqual((await call("POST", "/posts/p9/replies", {text: "late"}, "C")).status, 404);
  assert.ok(!(await val("posts/p9")) && !(await val("replies/p9")) && !(await val("users/C/replies")));
  // An answer saved while the reply above it is being removed stays
  await db.ref("posts/p8").set({chatId: chat("W"), timestamp: 1});
  const top = (await call("POST", "/posts/p8/replies", {text: "top"}, "C")).body.id;
  before("transaction", () => db.ref().update({[`replies/p8/${top}/kids/k1`]: {uid: "D", text: "kept", at: 2, likes: 0}, "posts/p8/replyCount": 2}));
  assert.strictEqual((await call("DELETE", `/posts/p8/replies/${top}`, null, "C")).status, 200);
  const thread = await val(`replies/p8/${top}`);
  assert.ok(!thread.uid && !thread.text && thread.kids.k1.text === "kept"); assert.strictEqual(await val("posts/p8/replyCount"), 1);
  console.log("ok deleted at the same time");

  // Account deletion takes their replies everywhere, and fixes the counts
  await db.ref("posts/p2").set({chatId: chat("A"), timestamp: 1}); await db.ref("users/A/posts/p2").set({timestamp: 1});
  await call("POST", "/posts/p2/replies", {text: "one"}, "B");
  const b2 = (await call("POST", R, {text: "two"}, "B")).body.id;
  await call("POST", R, {text: "answer", parent: b2}, "A");
  await db.ref("users/B/replies/ghost").set("deletedPost");
  const {deleteUserData} = require(ROOT + "/bgTasks/cloudTasks");
  await deleteUserData.run({data: {userId: "B"}});
  assert.ok(!(await val("users/B"))); assert.ok(!(await val("replies/p2"))); assert.ok(!(await val("posts/deletedPost")), "no ghost post");
  assert.strictEqual(await val("posts/p2/replyCount"), 0); assert.strictEqual(await val("posts/p1/replyCount"), 2);
  const left = await val(`replies/p1/${b2}`); assert.ok(!left.uid && !left.text && left.kids, "answers by others stay");
  await deleteUserData.run({data: {userId: "A"}});
  assert.ok(!(await val("posts/p2"))); assert.strictEqual(await val("posts/p1/replyCount"), 1);
  assert.strictEqual((await call("DELETE", "/user/posts/p1", null, "W")).status, 200);
  assert.ok(!(await val("replies/p1")) && !(await val("replyLikes/p1")));
  console.log("ok account and post deletion"); console.log("ALL PASSED"); process.exit(0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
