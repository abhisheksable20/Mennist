const admin = require("firebase-admin");
const {ServerValue} = require("firebase-admin/database");
const {onTaskDispatched} = require("firebase-functions/tasks");
const {checkAndMatchEcho} = require("../dataProcessing/geminiProcessing");
const jwt = require("jsonwebtoken");
const {isTalosUid} = require("../config/talos");
const {getFunctions} = require("firebase-admin/functions");
const {settleRematch} = require("../coins/coinService");
const {keyHash} = require("../auth/keyLogin");
const {userSessionPaths} = require("../auth/session");
const postRemoval = require("../dataProcessing/postRemoval");

if (!admin.apps.length) {
  admin.initializeApp();
}

const {accountRepliesRemoval, clearDeletedPost} = require("../replies/removeReply");

const db = admin.database();
const processNotification = getFunctions().taskQueue("processNotification");

/*
  Delete the user data when the users session expires
  Also when user wants to delete its own data
*/
exports.deleteUserData = onTaskDispatched({
  retryConfig: {
    maxAttempts: 3,
  },
  rateLimits: {
    maxConcurrentDispatches: 10,
  },
},
async (request) => {
  const {userId} = request.data;

  try {
    const [
      userPostsSnapshot, keySnapshot, recoverySnapshot, echoesSnapshot, inviteCodeSnapshot, pendingVideos, sessionPaths,
    ] = await Promise.all([
      db.ref(`users/${userId}/posts`).get(),
      db.ref(`users/${userId}/userDetail/publicKey`).get(),
      db.ref(`users/${userId}/recovery/hash`).get(),
      db.ref(`echoes/${userId}`).get(),
      db.ref(`invites/${userId}/code`).get(),
      // Video posts still being processed are dropped too
      db.ref("pendingVideoPosts").orderByChild("uid").equalTo(userId).get(),
      userSessionPaths(userId),
    ]);

    // Their replies on other people's posts (their own posts go with all their replies)
    const ownPosts = new Set(Object.keys(userPostsSnapshot.val() || {}));
    const replies = await accountRepliesRemoval(userId, ownPosts);
    const updates = {
      ...replies.updates,
      // Signed out on every device
      ...sessionPaths,
      [`users/${userId}`]: null,
      [`chats/${userId}`]: null,
      [`chatList/${userId}`]: null,
      [`echoMatches/${userId}`]: null,
      [`echoes/${userId}`]: null,
      [`postActions/${userId}`]: null,
      [`coins/${userId}`]: null,
      [`coinLedger/${userId}`]: null,
      [`coinChat/${userId}`]: null,
      [`chatOpen/${userId}`]: null,
      [`invites/${userId}`]: null,
      [`blocks/${userId}`]: null,
      [`receipts/${userId}`]: null,
    };

    // Their invite link stops working
    if (inviteCodeSnapshot.exists()) {
      updates[`inviteCodes/${inviteCodeSnapshot.val()}`] = null;
    }

    // The public key -> account entry, so the key can't point at a deleted account
    if (keySnapshot.exists()) {
      updates[`keyIndex/${keyHash(keySnapshot.val())}`] = null;
    }
    // A deleted account's recovery key must not lead anywhere
    if (recoverySnapshot.exists()) {
      updates[`recoveryIndex/${recoverySnapshot.val()}`] = null;
    }

    // Their posts (with vibe data) and their echoes in the shared match list
    userPostsSnapshot.forEach((postSnapshot) => {
      Object.assign(updates, postRemoval(postSnapshot.key));
    });
    pendingVideos.forEach((pending) => {
      updates[`pendingVideoPosts/${pending.key}`] = null;
    });
    echoesSnapshot.forEach((echoSnapshot) => {
      updates[`echoFeed/${echoSnapshot.key}`] = null;
    });

    await db.ref().update(updates);
    await Promise.all(replies.postIds.map(clearDeletedPost));

    // Files people sent to this user (Storage isn't part of the database update)
    const bucket = admin.storage().bucket();
    await Promise.all([
      bucket.deleteFiles({prefix: `chat-attachments/${userId}/`, force: true}),
      bucket.deleteFiles({prefix: `postPhotos/${userId}/`, force: true}), // their photos and unposted uploads
      bucket.deleteFiles({prefix: `postVideos/${userId}/`, force: true}), // their videos, including ones not yet posted
    ]);
  } catch (deleteError) {
    console.log("Failed to delete user data: ", deleteError);
    throw deleteError;
  }
},
);


// background work for vibe check for the post
// userId: Is the one to whom the notification will be send
// actorId: Is the person who trigger the notification for the receiver
exports.postVibeCheck = onTaskDispatched({
  retryConfig: {
    maxAttempts: 3,
  },
},
async (request) => {
  const {postId, actorId, postVibe} = request.data;
  try {
    // The notification goes to the post's real owner, read from the post (not the request)
    const [snapshot, ownerSnap] = await Promise.all([
      db.ref(`postVibeChecks/${postId}/${actorId}`).get(),
      db.ref(`posts/${postId}/chatId`).get(),
    ]);
    if (snapshot.exists() || !ownerSnap.exists()) {
      return;
    }

    // Record it and count it in one write
    await db.ref().update({
      [`postVibeChecks/${postId}/${actorId}`]: postVibe,
      [`posts/${postId}/vibeCheck/${postVibe}`]: ServerValue.increment(1),
    });

    const userId = jwt.verify(ownerSnap.val(), process.env.JWT_SECRET_KEY);
    if (isTalosUid(userId)) return;

    // eventId, userId, actorId, type, postId, echoId, chatId, vibe
    const notificationData = {
      eventId: `vibeCheck_${postId}_${userId}`,
      userId,
      actorId,
      type: "vibeCheck",
      postId,
      vibe: postVibe,
    };

    await processNotification.enqueue(notificationData);
  } catch (error) {
    console.error("Error processing post vibe check:", error);
    throw error;
  }
},
);

// Settle the rematch charge without letting a coin error break matching
const settleRematchSafely = async (userId, rematchId, success) => {
  if (!rematchId) {
    return;
  }
  try {
    await settleRematch(userId, rematchId, success);
  } catch (settleErr) {
    // The hourly job refunds anything left behind
    console.error(`Rematch settle failed: ${rematchId}`, settleErr);
  }
};

// How many recent echoes from other people each match compares against.
// Keeps the database read and the Gemini prompt the same size as the site grows.
const ECHO_CANDIDATES = 150;
let echoFeedReady = false;

/*
  echoFeed/{echoId} = {uid, echo, timestamp, chatId}: every echo in one flat,
  indexed list, so matching reads only the newest ones. Echoes saved before the
  feed existed are copied in once, the first time matching runs.
*/
const ensureEchoFeed = async () => {
  if (echoFeedReady) return;
  if ((await db.ref("echoFeedMeta/ready").get()).val() === true) {
    echoFeedReady = true;
    return;
  }
  const all = await db.ref("echoes").get();
  const updates = {};
  all.forEach((userSnap) => {
    userSnap.forEach((echoSnap) => {
      const e = echoSnap.val();
      // Waiting for its check, or not shared after it
      if (e && e.echo && (e.status || "completed") === "completed") {
        updates[`echoFeed/${echoSnap.key}`] = {
          uid: userSnap.key, echo: e.echo, timestamp: e.timestamp || 0, chatId: e.chatId || null,
        };
      }
    });
  });
  updates["echoFeedMeta/ready"] = true;
  await db.ref().update(updates);
  echoFeedReady = true;
};

const loadEchoCandidates = async (userId) => {
  await ensureEchoFeed();
  // A little extra, since the user's own echoes are skipped
  const snap = await db.ref("echoFeed").orderByChild("timestamp").limitToLast(ECHO_CANDIDATES + 25).get();
  const candidates = [];
  snap.forEach((child) => {
    const e = child.val();
    if (!e || !e.echo || e.uid === userId) return;
    candidates.push({echoId: child.key, echo: e.echo, timestamp: e.timestamp, chatId: e.chatId || null, ...(e.isAdult && {isAdult: true})});
  });
  return candidates.slice(-ECHO_CANDIDATES);
};

// A new echo waits this many tries (about 15 minutes) for its safety check
const MATCH_ATTEMPTS = 5;

/*
  Check an echo and find similar ones. Only an echo that passes joins echoFeed, where others can match it;
  one that doesn't is kept for its writer alone, who is told why.
*/
exports.matchEchoes = onTaskDispatched({
  retryConfig: {
    maxAttempts: MATCH_ATTEMPTS,
    minBackoffSeconds: 60,
    maxBackoffSeconds: 600,
  },
  timeoutSeconds: 120,
  rateLimits: {
    maxConcurrentDispatches: 5,
  },
}, async (req) => {
  const {userId, echoId, echo, rematchId} = req.data;
  const mine = `echoes/${userId}/${echoId}`;
  const result = `echoMatches/${userId}/${echoId}`;

  try {
    const {reason, adult, matches} = await checkAndMatchEcho(echo, await loadEchoCandidates(userId));

    const saved = (await db.ref(mine).get()).val();
    if (!saved) { // the account was deleted meanwhile
      await settleRematchSafely(userId, rematchId, false);
      return;
    }

    if (reason) {
      await db.ref().update({
        [`echoFeed/${echoId}`]: null,
        [result]: {status: "blocked", reason, completedAt: Date.now()},
        [`${mine}/status`]: "blocked",
        [`${mine}/matchCount`]: null,
      });
    } else {
      await db.ref().update({
        [`echoFeed/${echoId}`]: {
          uid: userId, echo, timestamp: saved.timestamp || 0, chatId: saved.chatId || null, ...(adult && {isAdult: true}),
        },
        [result]: {status: "completed", completedAt: Date.now(), matches},
        [`${mine}/status`]: "completed",
        // Shown on the echo's card, so the list needs no extra reads
        [`${mine}/matchCount`]: matches.length,
      });
    }

    // Paid/free rematch went through: the charge stays
    await settleRematchSafely(userId, rematchId, !reason);

    if (reason || matches.length > 0) {
      const type = reason ? "echoBlocked" : "echoMatch";
      await processNotification.enqueue({eventId: `${type}_${echoId}`, userId, type, echoId});
    }
  } catch (error) {
    console.error(`Echo matching failed: ${echoId}`, error);
    // A new echo stays waiting, unshared, until Cloud Tasks tries again.
    // A rematch fails at once instead, so its coins (or free rematch) go back.
    if (!rematchId && (req.retryCount || 0) < MATCH_ATTEMPTS - 1) throw error;

    await db.ref().update({
      [`${result}/status`]: "failed",
      [`${result}/error`]: "Echo matching failed",
      [`${result}/updatedAt`]: Date.now(),
      [`${mine}/status`]: "failed",
    });
    await settleRematchSafely(userId, rematchId, false);
  }
});


// userId: Is the one to whom the notification will be send
// actorId: Is the person who trigger the notification for the receiver
exports.processNotification = onTaskDispatched({
  retryConfig: {
    maxAttempts: 5,
    minBackoffSeconds: 10,
    maxBackoffSeconds: 300,
  },
  rateLimits: {
    maxConcurrentDispatches: 10,
  },

}, async (request) => {
  const {eventId, userId, actorId, type, postId, echoId, chatId, vibe, amount, streak, transferId} = request.data;

  // Talos characters have no account to notify
  if (!eventId || !userId || isTalosUid(userId)) {
    return;
  }

  // System notifications have no actor
  const systemTypes = ["echoMatch", "echoBlocked", "streakReminder", "inviteReward"];
  if (!systemTypes.includes(type) && (!actorId || userId === actorId)) {
    return;
  }

  const messages = {
    vibe: {
      title: "New vibe on your post",
      message: "Someone vibed with your post.",
    },
    vibeCheck: {
      title: "New vibe check",
      message: vibe ?
        `Someone marked your post as ${vibe}.` :
        "Someone vibe-checked your post.",
    },
    reply: {
      title: "New reply",
      message: "Someone replied to your Vibe.",
    },
    answer: {
      title: "New reply",
      message: "Someone answered your reply.",
    },
    echoBlocked: {
      title: "About your Echo",
      message: "Your Echo wasn't shared. Open it to see why.",
    },
    echoMatch: {
      title: "New Echo match",
      message: "Someone has an Echo similar to yours.",
    },
    message: {
      title: "New message",
      message: "Someone sent you a message.",
    },
    attachment: {
      title: "New attachment",
      message: "Someone sent you an attachment.",
    },
    coinTransfer: {
      title: "Coins received",
      message: amount ?
        `Someone sent you ${amount} Sakesnake Coins. Accept or decline within 48 hours.` :
        "Someone sent you Sakesnake Coins.",
    },
    inviteReward: {
      title: "Your invite paid off",
      message: `A friend you invited kept their Ritzz going. You got ${amount} coins.`,
    },
    streakReminder: {
      title: "Keep your Ritzz alive",
      message: streak ?
        `Your ${streak}-day Ritzz ends at midnight. Post today to keep it!` :
        "Post today to keep your Ritzz!",
    },
  };

  const content = messages[type];

  if (!content) {
    throw new Error("Unsupported notification type");
  }

  const notification = {
    ...content,
    type,
    timestamp: Date.now(),
    ...(postId && {postId}),
    ...(echoId && {echoId}),
    ...(chatId && {chatId}),
    ...(vibe && {vibe}),
    ...(amount && {amount}),
    ...(streak && {streak}),
    ...(transferId && {transferId}),
  };

  // One already waiting stays as it is
  const user = db.ref(`users/${userId}`);
  if ((await user.child(`notification/${eventId}/timestamp`).get()).exists()) return;
  // The id is kept apart too, so the bell can count without downloading the notifications
  await user.update({
    [`notification/${eventId}`]: notification,
    [`notificationIds/${eventId}`]: true,
  });
});

