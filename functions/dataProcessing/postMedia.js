// Storage folders of a post's files (the uploaded originals are raw-{i} and raw)
const photoDir = (uid, postId) => `postPhotos/${uid}/${postId}/`;
const videoDir = (uid, postId) => `postVideos/${uid}/${postId}/`;

// Finished files never change
const CACHE_CONTROL = "public, max-age=31536000, immutable";

// 16px wide preview as a data URL, from a sharp image
const blurPreview = async (image) =>
  "data:image/webp;base64," + (await image.resize(16).webp({quality: 50}).toBuffer()).toString("base64");

module.exports = {photoDir, videoDir, CACHE_CONTROL, blurPreview};
