const admin = require("firebase-admin");
const {ServerValue} = require("firebase-admin/database");
const postRemoval = require("../dataProcessing/postRemoval");
const db = admin.database();

/*
  replies/{postId}/{replyId} = {uid, text, at, likes, reports, kids: {answerId: same fields}}
  replyLikes/{postId}/{uid}/{replyId} = true
  users/{uid}/replies/{replyId} = "postId" or "postId/parentId", so account deletion can find them
*/
const replyPath = (postId, id, parent) => `replies/${postId}/${parent ? `${parent}/kids/` : ""}${id}`;

// The write that removes a reply. One with answers keeps its place (without author or text), so they stay readable.
const removal = (path, reply) => reply.kids ?
  {[`${path}/uid`]: null, [`${path}/text`]: null, [`${path}/reports`]: null} :
  {[path]: null};

// Counting on a post that was deleted meanwhile brings posts/{postId} back as an empty post.
// Run after changing replyCount: takes that away again. True if the post is gone.
const clearDeletedPost = async (postId) => {
  if ((await db.ref(`posts/${postId}/chatId`).get()).exists()) return false;
  await db.ref().update(postRemoval(postId));
  return true;
};

// Everything to write when an account is deleted, and the posts it changes the count of.
// skip: their own posts, which are removed whole.
const accountRepliesRemoval = async (uid, skip) => {
  const index = (await db.ref(`users/${uid}/replies`).get()).val() || {};
  const mine = Object.entries(index)
      .map(([id, where]) => [id, ...where.split("/")])
      .filter(([, postId]) => !skip.has(postId));
  const found = await Promise.all(mine.map(([id, postId, parent]) => db.ref(replyPath(postId, id, parent)).get()));

  const updates = {};
  const counts = {};
  found.forEach((snap, i) => {
    const reply = snap.val();
    if (!reply || !reply.uid) return; // already gone, with its post or on its own
    const [id, postId, parent] = mine[i];
    Object.assign(updates, removal(replyPath(postId, id, parent), reply));
    counts[postId] = (counts[postId] || 0) - 1;
  });
  Object.keys(counts).forEach((postId) => {
    updates[`posts/${postId}/replyCount`] = ServerValue.increment(counts[postId]);
  });
  return {updates, postIds: Object.keys(counts)};
};

module.exports = {replyPath, clearDeletedPost, accountRepliesRemoval};
