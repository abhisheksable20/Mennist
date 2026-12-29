// Limits here that the website also checks are in client/src/config/postLimits.js (a test there compares them).

// Photos on posts. Phones upload the original to postPhotos/{uid}/{postId}/raw-{i};
// the server checks and compresses it into postPhotos/{uid}/{postId}/{i}, then deletes the original.
module.exports = {
  // The categories AI can give a post (stored in lowercase)
  CATEGORIES: ["Love", "Friendship", "Family", "Education", "Career", "Finance", "Mental Health", "Technology", "Gaming",
    "Entertainment", "Politics", "Health", "Confession", "Motivation", "Other"],
  MAX_TITLE: 70,
  MAX_TEXT: 2000,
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

// Videos on posts (one per post). Phones upload the original to postVideos/{uid}/{postId}/raw;
// processPostVideo checks it, makes a 720p MP4 and a poster, deletes the original, then publishes the post.
module.exports.video = {
  // Biggest original accepted (a 60 s 1080p phone video is usually 60 to 130 MB).
  MAX_BYTES: 200 * 1024 * 1024,
  MAX_SECONDS: 60,
  // Containers ffmpeg may open (MP4/MOV from phones, WebM from desktops). Anything else is refused.
  CONTAINERS: ["mov,mp4,m4a,3gp,3g2,mj2", "matroska,webm"],
  // Biggest frame accepted (4K is 3840x2160); stops huge frames from using all the memory.
  MAX_EDGE: 4096,
  MAX_PIXELS: 4096 * 2304,
  // ffmpeg is stopped after this and the video refused (a 60 s 4K clip takes about a minute on 2 vCPUs).
  FFMPEG_TIMEOUT_MS: 6 * 60 * 1000,
  // Output: 720 on the short side, 30 fps at most, H.264 + AAC, about 15-20 MB a minute.
  SHORT_EDGE: 720,
  MAX_FPS: 30,
  CRF: 26,
  MAX_KBPS: 2500,
  AUDIO_KBPS: 96,
  // Small H.264/AAC MP4s at or under these are only repackaged (seconds, almost no CPU).
  COPY_MAX_KBPS: 3000,
  // How long the upload link from POST /post-video stays valid; an original never posted is deleted after this.
  DRAFT_TTL_SECONDS: 3600,
  CLEANUP_AFTER_SECONDS: 2 * 3600,
  // How long Cloud Storage keeps an unused upload link working.
  UPLOAD_LINK_SECONDS: 7 * 24 * 3600,
};
