// Everything stored about a post, as an update that deletes it (the writer's profile copy is separate)
const NODES = ["posts", "postPaid", "unlocks", "vibes", "postVibeChecks", "replies", "replyLikes"];

module.exports = (postId) => Object.fromEntries(NODES.map((node) => [`${node}/${postId}`, null]));
