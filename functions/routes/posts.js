const express = require("express");
const router = express.Router();
const admin = require("firebase-admin");
const jwt = require("jsonwebtoken");
const {isLoggedIn} = require("../middleware/authenticUser");
const crypto = require("crypto");
const {
  publicReadLimiter, globalLimiter, postLimiter, dailyAiLimiter, vibeLimiter, reportLimiter, coinLimiter, attachmentLimiter,
} = require("../middleware/rateLimiter");
const {validate} = require("express-validation");
const {postValidation, photoDraftValidation, videoDraftValidation, reportValidation, vibeCheckValidation} =
  require("../validators/postValidator");
const {postFetching, parseEndAt, toCardPost} = require("../dataProcessing/postsProcessing");
const {recordDailyPost, ownsUnlock, unlockPost, CoinError} = require("../coins/coinService");
const coinCfg = require("../config/coins");
const photoCfg = require("../config/posts");
const videoCfg = photoCfg.video;
const storageUrl = require("../dataProcessing/storageUrl");
const {GoogleGenAI} = require("@google/genai");
const {getFunctions} = require("firebase-admin/functions");

const taskQueue = getFunctions().taskQueue("postVibeCheck");
const notificationQueue = getFunctions().taskQueue("processNotification");
const videoQueue = getFunctions().taskQueue("processPostVideo");

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});
const db = admin.database();
const getBucket = () => admin.storage().bucket();

const retrieveLimit = 10;
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
// The categories Gemini can give a post (stored in lowercase)
const CATEGORIES = new Set(["love", "friendship", "family", "education", "career", "finance", "mental health",
  "technology", "gaming", "entertainment", "politics", "health", "confession", "motivation", "other"]);

const photoPath = (uid, postId, i) => `postPhotos/${uid}/${postId}/${i}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The signed draft from POST /post-photos or /post-video: {u: uid, p: postId, n: photos} or {u, p, v: 1}
const openDraft = async (uid, draft) => {
  let d;
  try {
    d = jwt.verify(draft, process.env.JWT_SECRET_KEY);
  } catch (e) {
    d = null;
  }
  const what = d && d.v ? "video" : "photos";
  if (!d || d.u !== uid) {
    throw new CoinError(400, "BAD_DRAFT", `Your ${what} expired. Add ${d && d.v ? "it" : "them"} again.`);
  }
  // A draft makes one post only (reusing it would overwrite that post)
  const [posted, pending] = await Promise.all([
    db.ref(`users/${uid}/posts/${d.p}/timestamp`).get(),
    d.v ? db.ref(`pendingVideoPosts/${d.p}/uid`).get() : null,
  ]);
  if (posted.exists() || (pending && pending.exists())) {
    throw new CoinError(409, "DRAFT_USED", `This ${d.v ? "video is" : "post is"} already posted.`);
  }
  return d;
};

// The video must be fully uploaded before its post is accepted (an unfinished upload has no file yet)
const checkVideoUploaded = async (uid, d) => {
  const [exists] = await getBucket().file(`postVideos/${uid}/${d.p}/raw`).exists();
  if (!exists) throw new CoinError(409, "UPLOAD_INCOMPLETE", "Your video didn't finish uploading. Try again.");
};

/*
  Check the photos of a draft and give each one a download link.
  The compressed photos have no token, so nobody can open them until the post is made.
  setMetadata adds the token and returns the photo's details in one Storage call;
  a photo still being compressed isn't there yet, so wait for it.
*/
const publishPhotos = async (uid, d) => {
  const files = Array.from({length: d.n}, (_, i) => getBucket().file(photoPath(uid, d.p, i)));
  const metas = new Array(d.n).fill(null);
  const giveUp = Date.now() + photoCfg.PROCESS_WAIT_MS;
  for (let wait = 400; ; wait = Math.min(wait * 1.5, 2000)) {
    await Promise.all(files.map(async (file, i) => {
      if (metas[i]) return;
      metas[i] = await file.setMetadata({metadata: {firebaseStorageDownloadTokens: crypto.randomUUID()}})
          .then(([meta]) => meta, () => null);
    }));
    if (metas.every(Boolean)) break;
    if (Date.now() > giveUp) {
      throw new CoinError(409, "UPLOAD_INCOMPLETE", "Some photos didn't finish uploading. Try again.");
    }
    await sleep(wait);
  }
  if (metas.some((m) => m.metadata.failed)) {
    await getBucket().deleteFiles({prefix: `postPhotos/${uid}/${d.p}/`, force: true}).catch(() => {});
    throw new CoinError(422, "BAD_PHOTO", "One of the photos couldn't be opened. Try a JPG, PNG or WebP photo.");
  }
  return {
    postId: d.p,
    blur: metas[0].metadata.blur,
    urls: metas.map((m) => storageUrl(m.name, m.metadata.firebaseStorageDownloadTokens)),
  };
};

// Upload links for a post's photos. Nothing is written to the database:
// the draft is a signed token that POST /posts checks.
router.post("/post-photos", isLoggedIn, attachmentLimiter, validate(photoDraftValidation), async (req, res) => {
  const {sizes} = req.body;
  const uid = req.user.uid;
  try {
    const postId = db.ref("posts").push().key;
    const origin = req.get("origin") || undefined; // CORS already limited this to allowed origins
    // Originals go to raw-{i}; processPostPhoto compresses each one when it lands.
    // contentLength fixes each upload's size, so Storage refuses anything bigger.
    const uploadUrls = await Promise.all(sizes.map((contentLength, i) =>
      getBucket().file(photoPath(uid, postId, `raw-${i}`))
          .createResumableUpload({origin, metadata: {contentType: "application/octet-stream", contentLength}})
          .then(([url]) => url)));
    // Photos that are never posted are deleted later (the draft has expired by then)
    await videoQueue.enqueue({uid, postId, cleanup: true, photos: true}, {scheduleDelaySeconds: videoCfg.CLEANUP_AFTER_SECONDS});
    const draft = jwt.sign({u: uid, p: postId, n: sizes.length}, process.env.JWT_SECRET_KEY, {expiresIn: photoCfg.DRAFT_TTL});
    return res.status(200).send({draft, uploadUrls});
  } catch (draftErr) {
    console.error("Photo draft error:", draftErr);
    return res.status(500).send({error: "Something went wrong!"});
  }
});

/*
  Upload link for a post's video (one per post). The original goes straight to Storage;
  processPostVideo makes the 720p version once the post is sent. A cleanup task is queued now
  so an original that's never posted doesn't stay in Storage.
*/
router.post("/post-video", isLoggedIn, attachmentLimiter, validate(videoDraftValidation), async (req, res) => {
  const uid = req.user.uid;
  try {
    const postId = db.ref("posts").push().key;
    const origin = req.get("origin") || undefined; // CORS already limited this to allowed origins
    // contentLength fixes the upload's size, so Storage refuses anything bigger than declared (and the
    // validator refused anything over the limit)
    const [uploadUrl] = await getBucket().file(`postVideos/${uid}/${postId}/raw`)
        .createResumableUpload({origin, metadata: {contentType: "application/octet-stream", contentLength: req.body.size}});
    await videoQueue.enqueue({uid, postId, cleanup: true}, {scheduleDelaySeconds: videoCfg.CLEANUP_AFTER_SECONDS});
    const draft = jwt.sign({u: uid, p: postId, v: 1}, process.env.JWT_SECRET_KEY, {expiresIn: videoCfg.DRAFT_TTL_SECONDS});
    return res.status(200).send({draft, uploadUrl});
  } catch (draftErr) {
    console.error("Video draft error:", draftErr);
    return res.status(500).send({error: "Something went wrong!"});
  }
});

// Full text and photos of a paid post, for its writer and people who unlocked it
router.get("/posts/:postId/paid", isLoggedIn, globalLimiter, async (req, res) => {
  const postId = req.params.postId;
  if (!SAFE_ID.test(postId || "")) {
    return res.status(400).send({error: "Something went wrong!"});
  }
  try {
    const [paidSnap, unlockSnap] = await Promise.all([
      db.ref(`postPaid/${postId}`).get(),
      db.ref(`unlocks/${postId}/${req.user.uid}`).get(),
    ]);
    const paid = paidSnap.val();
    if (!paid) {
      return res.status(404).send({error: "Post not found."});
    }
    if (paid.author !== req.user.uid && !(unlockSnap.val() > 0)) {
      return res.status(402).send({locked: true});
    }
    return res.status(200).send({content: paid.content, photoUrls: paid.photoUrls || [], video: paid.video || null});
  } catch (paidErr) {
    console.error("Paid post read error:", paidErr);
    return res.status(500).send({error: "Internal server error"});
  }
});

// Pay for a paid post
router.post("/posts/:postId/unlock", isLoggedIn, coinLimiter, async (req, res) => {
  const postId = req.params.postId;
  if (!SAFE_ID.test(postId || "")) {
    return res.status(400).send({error: "Something went wrong!"});
  }
  try {
    return res.status(200).send(await unlockPost(req.user.uid, postId));
  } catch (unlockErr) {
    if (unlockErr instanceof CoinError) {
      return res.status(unlockErr.status).send({code: unlockErr.code, message: unlockErr.message});
    }
    console.error("Unlock error:", unlockErr);
    return res.status(500).send({error: "Internal server error"});
  }
});

// Get all the database posts
router.get("/posts", isLoggedIn, globalLimiter, async (req, res) => {
  const endAt = parseEndAt(req.query.endAt);
  try {
    const ref = db.ref("posts");
    const data = await postFetching(ref, endAt, retrieveLimit);

    return res.status(200).send(data);
  } catch (getError) {
    console.log(getError);
    return res.status(500).send("Something went wrong!");
  }
});

// Get a specific post
router.get("/posts/:postId", publicReadLimiter, async (req, res) => {
  try {
    const postId = req.params.postId;
    if (!SAFE_ID.test(postId || "")) {
      res.status(400).send({
        error: "Something went wrong!",
      });

      return;
    }

    const snapshot = await db.ref(`posts/${postId}`).once("value");
    if (!snapshot.exists()) {
      return res.status(404).send({error: "No post found!"});
    }

    const data = snapshot.val();
    delete data.userUniqueId;
    delete data.postActions;

    const post = {
      id: snapshot.key,
      ...data,
    };

    return res.status(200).send(post);
  } catch (fetchErr) {
    return res.status(500).send({
      error: "Internal server error",
    });
  }
});

// Get specific category posts from database
router.get("/suggestPost/:category", isLoggedIn, globalLimiter, async (req, res) => {
  try {
    const postCategory = String(req.params.category || "").toLowerCase();
    if (!CATEGORIES.has(postCategory)) {
      return res.status(400).send({
        error: "Category not found.",
      });
    }

    const snapshot = await db
        .ref("posts")
        .orderByChild("category")
        .equalTo(postCategory)
        .limitToFirst(retrieveLimit)
        .once("value");

    if (!snapshot.exists()) {
      return res.status(200).send([]);
    }

    const data = [];

    snapshot.forEach((child) => {
      data.push(toCardPost(child.key, child.val()));
    });

    return res.status(200).send(data);
  } catch (postFetchError) {
    console.log("Suggestion fetching error:", postFetchError);
    return res.status(500).send("Internal server error!");
  }
});

// Submit the post in database
router.post("/posts", isLoggedIn, postLimiter, dailyAiLimiter, validate(postValidation), async (req, res) => {
  try {
    const userUniqueId = req.user.uid;

    const {title, content, price, draft, repliesOff} = req.body;

    // Checks that can fail run before the Gemini call
    if (price) {
      const longest = (await db.ref(`coins/${userUniqueId}/streak/longest`).get()).val() || 0;
      if (longest < coinCfg.PAID_POST_MIN_STREAK) {
        return res.status(403).send({code: "STREAK_REQUIRED",
          message: `Reach a ${coinCfg.PAID_POST_MIN_STREAK}-day Ritzz to make paid posts.`});
      }
    }
    const d = draft ? await openDraft(userUniqueId, draft) : null;
    if (d && d.v) await checkVideoUploaded(userUniqueId, d);
    const photos = d && !d.v ? await publishPhotos(userUniqueId, d) : null;

    let aiData = {
      category: "Other",
      nsfw: false,
    };

    try {
      aiData = await postClassification(title, content);
    } catch (geminiError) {
      console.error("Gemini classification failed:", geminiError);
    }

    const timestamp = Date.now();
    const postData = {
      title,
      content,
      timestamp,
      isAdult: aiData.nsfw,
      category: aiData.category.toLowerCase(),
      chatId: req.user.chatId,
    };
    if (repliesOff) postData.repliesOff = true;
    const profileCopy = {title, content, timestamp, isAdult: aiData.nsfw};

    const postId = d ? d.p : db.ref("posts").push().key;
    const updates = {};

    if (photos) {
      postData.photos = profileCopy.photos = photos.urls.length;
      postData.blur = photos.blur;
    }
    if (price) {
      // Everyone reads a short preview; the rest is in postPaid, which the feed never reads
      const cut = Math.min(coinCfg.PAID_POST_PREVIEW_CHARS, Math.floor(content.length * 0.3));
      postData.content = content.slice(0, cut).trimEnd() + "…";
      postData.price = profileCopy.price = price;
      updates[`postPaid/${postId}`] = {content, photoUrls: photos ? photos.urls : null, author: userUniqueId};
    } else if (photos) {
      postData.photoUrls = photos.urls;
    }

    if (d && d.v) {
      // Published by processPostVideo once the video is ready (usually under a minute)
      // Created only if absent, so sending the same draft twice at once makes one post
      const pending = {uid: userUniqueId, post: postData, profile: profileCopy, paid: updates[`postPaid/${postId}`] || null};
      const {committed} = await db.ref(`pendingVideoPosts/${postId}`).transaction((cur) => cur === null ? pending : undefined);
      if (!committed) throw new CoinError(409, "DRAFT_USED", "This video is already posted.");
      try {
        await videoQueue.enqueue({postId});
      } catch (queueErr) {
        // Nothing would process it: take it back, so the same draft can be sent again
        await db.ref(`pendingVideoPosts/${postId}`).remove();
        throw queueErr;
      }
    } else {
      // The post and its copy on the user's profile, in one write
      updates[`posts/${postId}`] = postData;
      updates[`users/${userUniqueId}/posts/${postId}`] = profileCopy;
      await db.ref().update(updates);
    }

    // Streak + Sakesnake Coins. A coin error must never fail the post itself.
    // A video post counts once processPostVideo publishes it, so a refused video never counts.
    let coins = null;
    try {
      if (!(d && d.v)) coins = await recordDailyPost(userUniqueId, content);
    } catch (coinError) {
      console.error("Streak update failed:", coinError);
    }

    return res.status(200).send({message: "Post submitted successfully.", coins, processing: Boolean(d && d.v)});
  } catch (submitError) {
    if (submitError instanceof CoinError) {
      return res.status(submitError.status).send({code: submitError.code, message: submitError.message});
    }
    console.error("Submit Error:", submitError);
    return res.status(500).send("Internal Server Error.");
  }
});

// Classifying the post according to their title and content also checking nsfw
const postClassification = async (title, content) => {
  const prompt = `
You are an AI content classifier.

Return ONLY valid JSON.

Categories:
Love
Friendship
Family
Education
Career
Finance
Mental Health
Technology
Gaming
Entertainment
Politics
Health
Confession
Motivation
Other

Return JSON:

{
  "category":""
  "nsfw":false
}

Title:
${title}

Content:
${content}
`;

  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          category: {
            type: "STRING",
            enum: [
              "Love",
              "Friendship",
              "Family",
              "Education",
              "Career",
              "Finance",
              "Mental Health",
              "Technology",
              "Gaming",
              "Entertainment",
              "Politics",
              "Health",
              "Confession",
              "Motivation",
              "Other",
            ],
          },
          nsfw: {type: "BOOLEAN"},
        },
        required: ["category", "nsfw"],
      },
    },
  });

  const text = response.text;
  const cleanedText = text
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

  return JSON.parse(cleanedText);
};


// Post like counter functions
router.put("/vibes/:postId", isLoggedIn, vibeLimiter, async (req, res) => {
  const user = req.user.uid;
  const postId = req.params.postId;

  if (!SAFE_ID.test(postId || "")) {
    return res.status(400).send({error: "Failed to process your request!"});
  }

  try {
    // The notification goes to the post's real owner, read from the post itself
    const [ownerSnap, userSnapshot] = await Promise.all([
      db.ref(`posts/${postId}/chatId`).get(),
      db.ref(`vibes/${postId}/userId/${user}`).get(),
    ]);
    const ownerChatId = ownerSnap.val();
    if (!ownerChatId) {
      return res.status(404).send({error: "Post not found."});
    }
    if (userSnapshot.exists()) {
      return res.status(403).send({error: "You already matched the vibe"});
    }
    const reveiverUserId = jwt.verify(ownerChatId, process.env.JWT_SECRET_KEY);

    // Mark the vibe and count it in one write (the server adds 1, no transaction needed)
    await db.ref().update({
      [`vibes/${postId}/userId/${user}`]: true,
      [`vibes/${postId}/count`]: admin.database.ServerValue.increment(1),
    });

    // eventId, userId, actorId, type, postId, echoId, chatId, vibe
    const notificationData = {
      eventId: `vibe_${postId}_${user}`,
      userId: reveiverUserId,
      actorId: user,
      type: "vibe",
      postId,
    };

    await notificationQueue.enqueue(notificationData);

    return res.status(200).send("Vibe Matched!");
  } catch (relError) {
    console.log("vibe marking error: ", relError);
    return res.status(500).send({error: "Internal server error"});
  }
});

// Vibe check the post
router.post("/vibeCheck", isLoggedIn, vibeLimiter, validate(vibeCheckValidation), async (req, res) => {
  const userId = req.user.uid;
  const {postId, chatId, postVibe} = req.body;

  try {
    // Each Vibe Check option is unlocked with Sakesnake Coins
    if (!(await ownsUnlock(userId, `vibe_${postVibe}`))) {
      return res.status(402).send({code: "VIBE_LOCKED", vibe: postVibe, message: "Unlock this vibe with coins first."});
    }

    await taskQueue.enqueue({postId, actorId: userId, postVibe, userChatId: chatId});
    return res.status(200).send({Message: "Vibe registered sucessfully!"});
  } catch (vibeCheckErr) {
    console.error("Vibe check failed:", vibeCheckErr);
    return res.status(500).send({error: "Internal server error"});
  }
});

// Send the type of vibe check to client side
router.get("/vibeCheck/:postId", isLoggedIn, globalLimiter, async (req, res) => {
  const userId = req.user.uid;
  const postId = req.params.postId;

  if (!SAFE_ID.test(postId || "")) {
    return res.status(400).send({error: "Failed to process your request!"});
  }

  try {
    const snapshot = await db.ref(`postVibeChecks/${postId}/${userId}`).get();
    const postVibe = snapshot.exists() ? snapshot.val() : null;

    return res.status(200).send({postVibe});
  } catch (postVibeError) {
    console.log("Failed to get post vibe check type: ", postVibeError);
    return res.status(500).send("Internal server error!");
  }
});

// Report the post
router.post("/report", isLoggedIn, reportLimiter, validate(reportValidation), async (req, res) => {
  const user = req.user.uid;
  const {reason, postOwnerChatId, postId} = req.body;

  if (!postOwnerChatId || !postId) {
    return res.status(400).send({error: "Something went wrong!"});
  }

  try {
    // Report the real owner, read from our data (not from the request).
    // The same form reports posts and Echo matches; an echo's owner is in echoFeed.
    const [ownerSnap, echoOwnerSnap] = await Promise.all([
      db.ref(`posts/${postId}/chatId`).get(),
      db.ref(`echoFeed/${postId}/uid`).get(),
    ]);
    let kind = "posts";
    let recieverUserId = null;
    if (ownerSnap.exists()) {
      recieverUserId = jwt.verify(ownerSnap.val(), process.env.JWT_SECRET_KEY);
    } else if (echoOwnerSnap.exists()) {
      kind = "echoes";
      recieverUserId = echoOwnerSnap.val();
    } else {
      // Echo matched before echoFeed existed: the form sends the echo owner's
      // chatId. Trust it only if that user really has an echo with this id.
      let claimed = null;
      try {
        claimed = jwt.verify(postOwnerChatId, process.env.JWT_SECRET_KEY);
      } catch (tokenErr) {
        claimed = null;
      }
      const echoExists = typeof claimed === "string" && claimed &&
        (await db.ref(`echoes/${claimed}/${postId}/timestamp`).get()).exists();
      if (!echoExists) {
        return res.status(404).send({error: "Post not found."});
      }
      kind = "echoes";
      recieverUserId = claimed;
    }

    const reportData = {
      reason: reason,
      timestamp: Date.now(),
      userUniqueId: recieverUserId,
    };

    await db.ref(`reports/${kind}/${postId}/${user}`).set(reportData);
    return res.status(200).send({message: "Post reported successfully!"});
  } catch (reportError) {
    console.log("Failed to report post: ", reportError);
    res.status(500).send({error: "Internal server error."});
  }
});


// Get vibes count
router.get("/vibes/:postId", publicReadLimiter, async (req, res) => {
  const postId = req.params.postId;
  if (!SAFE_ID.test(postId || "")) {
    return res.status(400).send({error: "No data found"});
  }

  try {
    // Getting vibes count
    const countVal = (await db.ref(`vibes/${postId}/count`).once("value")).val();
    const count = countVal || 0;

    return res.status(200).send({count});
  } catch (relError) {
    console.log("vibe marking error: ", relError);
    return res.status(500).send({error: "Internal server error"});
  }
});


module.exports = router;
