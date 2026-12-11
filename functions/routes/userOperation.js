const express = require("express");
const admin = require("firebase-admin");
const {authUser, isLoggedIn, issueSession, chatIdFor, forgetSession} = require("../middleware/authenticUser");
const {verifyChallenge} = require("../auth/keyLogin");
const {postFetching: fetchPosts, parseEndAt, toCardPost} = require("../dataProcessing/postsProcessing");
const {signupLimiter, loginLimiter, globalLimiter, sensitiveLimiter, publicReadLimiter} = require("../middleware/rateLimiter");
const {DEFAULT_AVATAR, validateAvatar, avatarTier} = require("../validators/avatarValidator");
const jwt = require("jsonwebtoken");
const {getFunctions} = require("firebase-admin/functions");
const crypto = require("crypto");
const {ensureWallet, getUnlocks, acceptInvite} = require("../coins/coinService");

// Stable per-user seed for the Mythic avatar look (never reveals the user id)
const mythicSeed = (userId) => crypto
    .createHmac("sha256", process.env.JWT_SECRET_KEY)
    .update(`mythic:${userId}`)
    .digest("hex")
    .slice(0, 16);

// Add tier, and the Mythic seed/edition, to an avatar that is being sent out
const withPremiumInfo = async (userId, result) => {
  const avatar = {...result.avatar};
  avatar.tier = avatarTier(result.premiumItems);
  if (avatar.set === "mythic") {
    avatar.mythicSeed = mythicSeed(userId);
    const edition = (await db.ref(`coins/${userId}/mythicEdition`).get()).val();
    avatar.mythicEdition = edition || null;
  }
  return avatar;
};


const router = express.Router();
const db = admin.database();

const taskQueue = getFunctions().taskQueue("deleteUserData");

const retrieveLimit = 10;

router.post("/create-user", signupLimiter, authUser, async (req, res) => {
  // New users get their wallet with the welcome bonus right away
  if (req.user.isNew) {
    try {
      await ensureWallet(req.user.uid);
      if (req.body.inviteCode) {
        await acceptInvite(req.user.uid, req.body.inviteCode, req.body.deviceFingerprint);
      }
    } catch (walletError) {
      // Not fatal: the wallet is also created on first use
      console.error("Wallet creation failed:", walletError);
    }
  }

  const payload = {chatId: req.user.chatId, isNew: req.user.isNew};
  return res.status(200).send(payload);
});

// Second step of logging in to an existing account: the browser answers the
// challenge it got from create-user, proving it holds the private key.
router.post("/login", loginLimiter, async (req, res) => {
  const {challengeId, answer} = req.body || {};
  try {
    const userId = await verifyChallenge(challengeId, answer);
    if (!userId) {
      return res.status(401).send({error: "Couldn't verify this device. Please try again."});
    }
    // Account was deleted while the challenge was open
    const exists = (await db.ref(`users/${userId}/userDetail/publicKey`).get()).exists();
    if (!exists) {
      return res.status(401).send({error: "Couldn't verify this device. Please try again."});
    }

    await issueSession(res, userId);
    return res.status(200).send({chatId: chatIdFor(userId), isNew: false});
  } catch (loginErr) {
    console.error("Login error:", loginErr);
    return res.status(500).send({error: "Internal server error!"});
  }
});

// Get the user avatar
router.get("/avatar/:chatId", publicReadLimiter, async (req, res) => {
  const chatId = req.params.chatId;
  if (!chatId) {
    return res.status(400).send({
      success: "false",
      message: "Failed to load your avatar",
    });
  }

  let userId;
  try {
    userId = jwt.verify(chatId, process.env.JWT_SECRET_KEY);
  } catch (tokenErr) {
    return res.status(404).json({success: false, message: "User not found."});
  }

  try {
    const snapshot = await db.ref(`users/${userId}/userDetail/avatar`).get();
    if (!snapshot.exists()) {
      return res.status(200).json({
        success: true,
        avatar: {...DEFAULT_AVATAR},
      });
    }

    const result = validateAvatar(snapshot.val());

    // Return defaults if previously stored data is invalid.
    return res.status(200).json({
      success: true,
      avatar: result.valid ?
        await withPremiumInfo(userId, result) :
        {...DEFAULT_AVATAR},
    });
  } catch (avatarFetchErr) {
    console.error("Get avatar error:", avatarFetchErr);
    return res.status(500).json({
      success: false,
      message: "Unable to load avatar.",
    });
  }
});

// Set the user avatar
router.post("/set-avatar", isLoggedIn, globalLimiter, async (req, res) => {
  const userId = req.user.uid;
  const {avatar} = req.body || {};

  const result = validateAvatar(avatar);

  if (!result.valid) {
    return res.status(400).json({
      success: false,
      message: result.message,
    });
  }

  try {
    // Premium items must be unlocked in the coin shop
    if (result.premiumItems.length > 0) {
      const unlocks = await getUnlocks(userId);
      const missing = result.premiumItems.find((id) => unlocks[id] !== true);
      if (missing) {
        return res.status(403).json({
          success: false,
          code: "ITEM_LOCKED",
          item: missing,
          message: "Unlock this item in the shop first.",
        });
      }
    }

    await db.ref(`users/${userId}/userDetail`).update(
        {avatar: result.avatar},
    );

    return res.status(200).json({
      success: true,
      message: "Avatar saved successfully.",
      avatar: await withPremiumInfo(userId, result),
    });
  } catch (avatarSetErr) {
    console.error("Save avatar error:", avatarSetErr);
    return res.status(500).json({
      success: false,
      message: "Unable to save avatar.",
    });
  }
});


// The privacy switches as saved on the server, so every device shows the same values
router.get("/privacy", isLoggedIn, globalLimiter, async (req, res) => {
  const detail = `users/${req.user.uid}/userDetail`;
  try {
    const [flag, receiptsOff] = await Promise.all([
      db.ref(`${detail}/chatFlag`).get(),
      db.ref(`${detail}/readReceiptsOff`).get(),
    ]);
    return res.status(200).json({chatFlag: flag.val() === true, readReceipts: receiptsOff.val() !== true});
  } catch (privacyErr) {
    console.log("Privacy settings read error: ", privacyErr);
    return res.status(500).send({error: "Internal server error!"});
  }
});

// Enable or Disable chat flag
router.post("/chatFlag", isLoggedIn, globalLimiter, async (req, res) => {
  const userId = req.user.uid;
  const {chatFlag} = req.body;

  if (typeof chatFlag !== "boolean") {
    return res.status(400).json({
      success: false,
      message: "chatFlag must be a boolean.",
    });
  }

  try {
    await db.ref(`users/${userId}/userDetail`).update({
      chatFlag: chatFlag,
    });

    return res.status(200).send({message: "Flag changed successfully!"});
  } catch (chatFlagError) {
    console.log("User post fetching error: ", chatFlagError);
    return res.status(500).send({error: "Internal server error!"});
  }
});

// Read receipts on or off (stored only when off)
router.post("/readReceipts", isLoggedIn, globalLimiter, async (req, res) => {
  const {readReceipts} = req.body;
  if (typeof readReceipts !== "boolean") {
    return res.status(400).json({message: "readReceipts must be a boolean."});
  }

  try {
    await db.ref(`users/${req.user.uid}/userDetail/readReceiptsOff`).set(readReceipts ? null : true);
    return res.status(200).send({readReceipts});
  } catch (receiptsError) {
    console.log("Read receipts error: ", receiptsError);
    return res.status(500).send({error: "Internal server error!"});
  }
});

// Fetch user specific posts
router.get("/posts", isLoggedIn, globalLimiter, async (req, res) => {
  const userId = req.user.uid;
  const endAt = parseEndAt(req.query.endAt);

  try {
    const ref = db.ref(`/users/${userId}/posts`);
    const data = await fetchPosts(ref, endAt, retrieveLimit);

    // The profile copies hold no stats: read each live post (one page, in parallel)
    const live = await Promise.all(data.postsData.map((post) => db.ref(`posts/${post.id}`).get()));
    data.postsData = live.map((snap, i) => snap.exists() ? toCardPost(snap.key, snap.val()) : data.postsData[i]);

    return res.status(200).send(data);
  } catch (userPostError) {
    console.log("User post fetching error: ", userPostError);
    return res.status(500).send({error: "Internal server error!"});
  }
});


// Delete user specific posts
router.delete("/posts/:postId", isLoggedIn, globalLimiter, async (req, res) => {
  const userId = req.user.uid;
  const postId = req.params.postId;

  if (!postId || !/^[A-Za-z0-9_-]{1,64}$/.test(postId)) {
    return res.status(400).send({error: "Failed to delete your post!"});
  }

  try {
    // Only the person who wrote the post may delete it (their profile copy says if it has photos or a video)
    const owned = (await db.ref(`users/${userId}/posts/${postId}`).get()).val();
    if (!owned || !owned.timestamp) {
      return res.status(404).send({error: "Post not found."});
    }

    // The post, its copy on the profile, paid content, unlocks and vibe data, in one write
    const updates = {
      [`posts/${postId}`]: null,
      [`users/${userId}/posts/${postId}`]: null,
      [`postPaid/${postId}`]: null,
      [`unlocks/${postId}`]: null,
      [`vibes/${postId}`]: null,
      [`postVibeChecks/${postId}`]: null,
    };

    await db.ref().update(updates);
    const folder = owned.video ? "postVideos" : owned.photos ? "postPhotos" : null;
    if (folder) {
      await admin.storage().bucket().deleteFiles({prefix: `${folder}/${userId}/${postId}/`, force: true})
          .catch((fileErr) => console.log("Post file deletion error: ", fileErr));
    }
    return res.status(200).send({success: "Post deleted successfully!"});
  } catch (delError) {
    console.log("Post deletion error: ", delError);
    return res.status(500).send({error: "Internal server error!"});
  }
});

// Delete user related whole data
router.delete("/delete-account", isLoggedIn, sensitiveLimiter, async (req, res) => {
  const sessionId = req.cookies.__session;
  const userId = req.user.uid;

  try {
    await taskQueue.enqueue({userId, sessionId});
    forgetSession(sessionId);
    res.clearCookie("__session");
    return res.status(200).send({
      message: "Your data deletion has been initiated.",
      success: true,
    });
  } catch (userDataDeleteError) {
    console.log("Failed to delete the user data: ", userDataDeleteError);
    return res.status(500).send({
      success: false,
      error: "Internal server error!",
    });
  }
});

const createNotificationId = (eventId) => {
  return crypto
      .createHmac("sha256", process.env.NOTIFICATION_SECRET)
      .update(eventId)
      .digest("hex");
};

// How many notifications are waiting on the server (for the bell badge, without opening it)
router.get("/notification-count", isLoggedIn, globalLimiter, async (req, res) => {
  try {
    const snapshot = await db.ref(`users/${req.user.uid}/notification`)
        .orderByChild("timestamp").limitToLast(100).get();
    return res.status(200).json({count: snapshot.numChildren()});
  } catch (countErr) {
    console.log("Failed to count notifications: ", countErr);
    return res.status(500).json({success: false, error: "Internal server error!"});
  }
});

// Fetch user notifications
router.get("/fetch-notifications", isLoggedIn, globalLimiter, async (req, res) => {
  const userId = req.user.uid;
  // Same cap as the badge count: the client deletes them all after this fetch
  const notificationLimit = 100;

  try {
    const snapshot = await db.ref(`users/${userId}/notification`).orderByChild("timestamp").limitToLast(notificationLimit).get();
    const notifications = [];

    if (snapshot.exists()) {
      snapshot.forEach((child) => {
        notifications.push({
          ...child.val(),
          eventId: createNotificationId(child.key),
        });
      });
    }

    // Latest notifications first
    notifications.reverse();

    return res.status(200).json({notifications});
  } catch (notificationErr) {
    console.log(`Failed to fetch notification for ${userId}: `, notificationErr);
    return res.status(500).send({
      success: false,
      error: "Internal server error!",
    });
  }
});

// Delete the notifications from the server
router.delete("/delete-notifications", isLoggedIn, globalLimiter, async (req, res) => {
  const userId = req.user.uid;

  // Only up to the newest one the client received, so one that arrived since isn't lost
  const before = Number(req.query.before);
  const ref = db.ref(`users/${userId}/notification`);

  try {
    if (Number.isFinite(before)) {
      const snapshot = await ref.orderByChild("timestamp").endAt(before).get();
      const updates = {};
      snapshot.forEach((child) => {
        updates[child.key] = null;
      });
      if (snapshot.exists()) await ref.update(updates);
    } else {
      await ref.remove();
    }
    return res.status(200).json({
      success: true,
      message: "Notifications deleted successfully.",
    });
  } catch (deleteErr) {
    console.error("Notification deletion error:", deleteErr);
    return res.status(500).json({
      success: false,
      message: "Failed to delete notifications.",
    });
  }
});

module.exports = router;
