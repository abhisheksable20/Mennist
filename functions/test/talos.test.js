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
let queueDown = false;
const fns = require(require.resolve("firebase-admin/functions", {paths: [ROOT]}));
fns.getFunctions = () => ({taskQueue: (name) => ({enqueue: async (d, o) => {
  if (queueDown) throw new Error("queue down");
  queued.push({name, d, o});
}})});
// Gemini, answered from here
const genaiPath = require.resolve("@google/genai", {paths: [ROOT]});
const genai = require(genaiPath);
const asked = [];
let answer = () => [];
const fakeGenai = {...genai, GoogleGenAI: class {
  constructor() {
    this.models = {generateContent: async (q) => {
      if (q.model !== "gemini-3.8-flash") return {text: "{\"verdict\":\"OK\"}"}; // the safety check of a reply
      asked.push(q); return {text: JSON.stringify(answer(q))};
    }};
  }
}};
require.cache[genaiPath].exports = fakeGenai;

(async () => {
  await db.ref().set(null);
  const service = require(ROOT + "/talos/talosService");
  const cfg = require(ROOT + "/config/talos");
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.set("trust proxy", true);
  app.use("/api", require(ROOT + "/routes/posts")); app.use("/api", require(ROOT + "/routes/replies"));
  app.use("/api/echoes", require(ROOT + "/routes/echoes")); app.use("/api/chats", require(ROOT + "/routes/chats"));
  app.use("/api/talos", require(ROOT + "/routes/talos"));
  app.use((err, req, res, next) => res.status(err.statusCode || 500).send({message: String(err.message || err)}));
  const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (method, path, body, uid) => {
    const r = await fetch(base + path, {method, headers: {"content-type": "application/json", "cookie": `__session=s_${uid}`}, body: body ? JSON.stringify(body) : undefined});
    return {status: r.status, body: await r.json().catch(() => null)};
  };
  const chat = (u) => jwt.sign(u, "test-secret");
  const val = async (p) => (await db.ref(p).get()).val();
  for (const u of ["OWN", "A"]) await db.ref(`sessions/s_${u}`).set({userId: u, expiresAt: Date.now() + 1e9});

  // Times are India time, and every day has one Echo, each character in turn
  const plan = service.planFor("2026-12-30");
  assert.deepStrictEqual(plan.map((p) => new Date(p.at).toISOString()), ["2026-12-29T20:30:00.000Z", "2026-12-30T12:30:00.000Z", "2026-12-30T16:30:00.000Z"]);
  const turns = ["2026-12-30", "2026-12-31", "2027-01-01"].map((d) => service.planFor(d).filter((p) => p.kind === "echo").map((p) => p.who).join());
  assert.strictEqual(new Set(turns).size, 3, turns.join(" "));
  assert.strictEqual(service.dayKey(0, Date.parse("2026-12-29T19:00:00Z")), "2026-12-30");
  console.log("ok times and turns");

  // Only the owner gets in
  assert.strictEqual((await call("GET", "/talos/drafts", null, "nobody")).status, 401);
  let r = await call("GET", "/talos/drafts", null, "OWN"); assert.deepStrictEqual([r.status, r.body.code], [403, "NO_OWNER"]);
  await db.ref("talos/owner").set(chat("OWN"));
  for (const [m, p, b] of [["GET", "/talos/drafts"], ["POST", "/talos/drafts", {}], ["PUT", "/talos/drafts/2026-12-30/raat", {status: "approved"}]]) {
    r = await call(m, p, b, "A"); assert.deepStrictEqual([r.status, r.body.code], [403, "NOT_OWNER"]);
  }
  // A database error is answered, not left hanging
  const ref = db.ref;
  db.ref = (p) => p === "talos/owner" ? {get: async () => {
    throw new Error("database down");
  }} : ref.call(db, p);
  r = await call("GET", "/talos/drafts", null, "OWN"); db.ref = ref; assert.strictEqual(r.status, 500);
  // Yesterday's leftovers aren't listed
  await db.ref(`talos/drafts/${service.dayKey(-1)}/raat`).set({text: "old", status: "new"});
  r = await call("GET", "/talos/drafts", null, "OWN"); assert.deepStrictEqual(r.body.days, {});
  console.log("ok owner only");

  // Writing: one request, unusable posts are left out, old days go
  const day = service.dayKey(1); const kinds = Object.fromEntries(service.planFor(day).map((p) => [p.who, p.kind]));
  const vibers = Object.keys(kinds).filter((k) => kinds[k] === "vibe"); const echoer = Object.keys(kinds).find((k) => kinds[k] === "echo");
  const good = (id) => ({id, title: `Title of ${id}`, text: `A small story written for ${id}, long enough.`, category: "Mental Health"});
  await db.ref("talos/drafts/2020-01-01/raat").set({text: "old"});
  answer = () => [good(vibers[0]), {...good(vibers[1]), text: "see https://spam.example for more of it"}, good(echoer)];
  r = await call("POST", "/talos/drafts", {}, "OWN"); assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.deepStrictEqual(Object.keys(r.body.days), [day]);
  assert.deepStrictEqual(Object.keys(r.body.days[day]).sort(), [vibers[0], echoer].sort());
  assert.strictEqual(asked.length, 1); assert.strictEqual(asked[0].model, cfg.MODEL);
  assert.strictEqual(await val("posts"), null, "nothing is public yet");
  // Again: only the missing one is asked for; then none
  answer = () => [good(vibers[1])];
  await service.writeTomorrow(); assert.strictEqual(asked.length, 2);
  assert.deepStrictEqual(asked[1].config.responseSchema.items.properties.id.enum, [vibers[1]]);
  assert.strictEqual(await service.writeTomorrow(), 0); assert.strictEqual(asked.length, 2);
  // The evening run asks Gemini on production only
  const {writeTalosPosts} = require(ROOT + "/bgTasks/talosTasks");
  await db.ref(`talos/drafts/${day}/${echoer}`).remove();
  answer = () => [good(echoer)];
  process.env.GCLOUD_PROJECT = "drumkit-5b886"; await writeTalosPosts.run({}); assert.strictEqual(asked.length, 2);
  process.env.GCLOUD_PROJECT = "mennist-4dda7"; await writeTalosPosts.run({}); assert.strictEqual(asked.length, 3);
  console.log("ok writing");

  // Publishing needs approval
  const [v1, v2] = vibers;
  assert.strictEqual(await service.publish(day, v1), false);
  r = await call("PUT", `/talos/drafts/${day}/${v1}`, {status: "live"}, "OWN"); assert.strictEqual(r.status, 400);
  r = await call("PUT", `/talos/drafts/${day}/nobody`, {status: "approved"}, "OWN"); assert.strictEqual(r.status, 404);
  queueDown = true;
  r = await call("PUT", `/talos/drafts/${day}/${v1}`, {status: "approved"}, "OWN"); assert.strictEqual(r.status, 500);
  assert.strictEqual(await val(`talos/drafts/${day}/${v1}/status`), "new", "not left approved without a task");
  queueDown = false;
  r = await call("PUT", `/talos/drafts/${day}/${v1}`, {status: "approved"}, "OWN"); assert.strictEqual(r.status, 200);
  const at = await val(`talos/drafts/${day}/${v1}/at`);
  assert.deepStrictEqual(queued.map((q) => [q.name, q.d.who, q.o.scheduleTime.getTime()]), [["publishTalos", v1, at]]);
  // Taken back before its time: nothing is posted
  await call("PUT", `/talos/drafts/${day}/${v1}`, {status: "skipped"}, "OWN"); assert.strictEqual(await service.publish(day, v1), false);
  await call("PUT", `/talos/drafts/${day}/${v1}`, {status: "approved"}, "OWN");
  assert.strictEqual(await service.publish(day, v1), true); assert.strictEqual(await service.publish(day, v1), false, "once only");
  assert.strictEqual(Object.keys(await val("posts")).length, 1);
  r = await call("PUT", `/talos/drafts/${day}/${v1}`, {status: "skipped"}, "OWN"); assert.strictEqual(r.status, 409);
  // Approved late: goes live right away
  queued.length = 0; await db.ref(`talos/drafts/${day}/${v2}/at`).set(1);
  await call("PUT", `/talos/drafts/${day}/${v2}`, {status: "approved"}, "OWN"); assert.deepStrictEqual(queued[0].o, {});
  console.log("ok approving");

  // In the feed, on its page, and labelled in both
  const id = Object.keys(await val("posts"))[0];
  r = await call("GET", "/posts", null, "A"); const card = r.body.postsData[0];
  assert.deepStrictEqual([card.talos, card.stats.replies, card.category], [v1, 0, "mental health"]);
  r = await call("GET", `/posts/${id}`, null, "A"); assert.strictEqual(r.body.talos, v1);
  const bulk = {}; for (let i = 0; i < 12; i++) bulk[`a${String(i).padStart(2, "0")}`] = {talos: v1, title: `n${i}`, content: "c", timestamp: i};
  bulk.zz = {talos: v2, title: "other", content: "c", timestamp: 1}; bulk.zy = {title: "member", content: "c", timestamp: 1};
  await db.ref("posts").update(bulk);
  r = await call("GET", `/talos/posts/${v1}`); assert.strictEqual(r.body.posts.length, 10); assert.ok(r.body.more);
  const r2 = await call("GET", `/talos/posts/${v1}?before=${r.body.posts[9].id}`); assert.strictEqual(r2.body.more, false);
  const all = [...r.body.posts, ...r2.body.posts]; assert.strictEqual(new Set(all.map((p) => p.id)).size, 13); assert.ok(all.every((p) => p.talos === v1));
  assert.strictEqual((await call("GET", "/talos/posts/nobody")).status, 404);
  console.log("ok feed and character page");

  // Members can like and reply, but there's nobody to chat with or notify
  const before = queued.length;
  assert.strictEqual((await call("POST", `/posts/${id}/replies`, {text: "same"}, "A")).status, 200);
  assert.strictEqual((await call("PUT", `/vibes/${id}`, null, "A")).status, 200);
  assert.strictEqual(queued.length, before, "nothing is queued for a character");
  const key = "x".repeat(43) + "=";
  const c = await call("POST", "/chats/get-publicKey", {chatId: chat(`talos_${v1}`)}, "A"); assert.ok(c.status >= 400);
  const s = await call("POST", "/chats/send-chat", {chatId: chat(`talos_${v1}`), encryptedMsg: key, senderPublicKey: key, nounce: "x".repeat(32)}, "A");
  assert.ok(s.status >= 400, String(s.status)); console.log("  send-chat answered", s.status);
  assert.strictEqual(await val("chats"), null);
  const {processNotification} = require(ROOT + "/bgTasks/cloudTasks");
  await processNotification.run({data: {eventId: "e", userId: `talos_${v1}`, actorId: "A", type: "reply", postId: id}});
  assert.strictEqual(await val("users/talos_" + v1), null);
  console.log("ok no chat, no notifications");

  // The Echo: on the Echoes page, never in matching
  await call("PUT", `/talos/drafts/${day}/${echoer}`, {status: "approved"}, "OWN"); await service.publish(day, echoer);
  r = await call("GET", "/echoes?first=1", null, "A"); assert.strictEqual(r.body.today.who, echoer);
  assert.ok(!(await call("GET", "/echoes", null, "A")).body.today);
  assert.strictEqual(await val("echoFeed"), null); assert.strictEqual(await val("echoes"), null);
  await db.ref("talos/echo/timestamp").set(Date.now() - 40 * 3600e3);
  assert.ok((await call("GET", "/echoes?first=1", null, "A")).body.today, "up until the next one");
  await db.ref("talos/echo/timestamp").set(Date.now() - 42 * 3600e3);
  assert.ok(!(await call("GET", "/echoes?first=1", null, "A")).body.today, "gone once the next one is overdue");
  console.log("ok Echo");
  console.log("ALL PASSED"); process.exit(0);
})().catch((e) => {
  console.error(e); process.exit(1);
});
