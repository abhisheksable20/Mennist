// Photos on posts. Files live in Cloud Storage at postPhotos/{uid}/{postId}/{index}.
module.exports = {
  // Most photos on one post.
  MAX_PHOTOS: 4,
  // Biggest photo accepted. The app shrinks photos to about 250 KB before upload.
  PHOTO_MAX_BYTES: 700 * 1024,
  // How long the upload links from POST /post-photos stay valid.
  DRAFT_TTL: "1h",
};
