// Photos on posts. Phones upload the original to postPhotos/{uid}/{postId}/raw-{i};
// the server checks and compresses it into postPhotos/{uid}/{postId}/{i}, then deletes the original.
module.exports = {
  // Most photos on one post.
  MAX_PHOTOS: 4,
  // Biggest original accepted (phone photos are usually 2 to 12 MB).
  RAW_MAX_BYTES: 20 * 1024 * 1024,
  // Formats the server accepts (checked from the file itself, not its name).
  FORMATS: ["jpeg", "png", "webp"],
  // Compressed size, like Instagram: at most 1080 wide and 1350 tall.
  MAX_WIDTH: 1080,
  MAX_HEIGHT: 1350,
  WEBP_QUALITY: 75,
  // How long the upload links from POST /post-photos stay valid.
  DRAFT_TTL: "1h",
  // How long POST /posts waits for the photos to finish compressing.
  PROCESS_WAIT_MS: 20000,
};
