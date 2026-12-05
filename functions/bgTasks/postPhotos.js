const admin = require("firebase-admin");
const {onObjectFinalized} = require("firebase-functions/v2/storage");
const cfg = require("../config/posts");

if (!admin.apps.length) {
  admin.initializeApp();
}

const RAW = /^(postPhotos\/[^/]+\/[^/]+\/)raw-([0-9])$/;

const PNG = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
const looksLikePhoto = (b) => (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) || // JPEG
  b.subarray(0, 8).equals(PNG) ||
  (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP");

/*
  Turn an uploaded original into the photo people see:
  check it really is an image, turn it upright, drop all metadata (GPS included),
  shrink it to 1080x1350 at most and save it as WebP with a 16px blurred preview.
  A file that isn't a readable image leaves an empty file marked as failed, so the post can say so.
*/
const processUpload = async (bucket, name) => {
  const m = RAW.exec(name);
  if (!m) return;
  const sharp = require("sharp");
  sharp.cache(false);
  const raw = bucket.file(name);
  const out = bucket.file(m[1] + m[2]);

  try {
    const [input] = await raw.download();
    // Only JPEG, PNG and WebP files reach the image decoder (never SVG, HEIF, TIFF, ... named as a photo)
    if (!looksLikePhoto(input)) throw new Error("not a JPEG, PNG or WebP file");
    const image = sharp(input, {limitInputPixels: 100e6, failOn: "error"});
    const {format} = await image.metadata();
    if (!cfg.FORMATS.includes(format)) throw new Error("format " + format);

    const upright = image.rotate();
    const [photo, blur] = await Promise.all([
      upright.clone().resize({width: cfg.MAX_WIDTH, height: cfg.MAX_HEIGHT, fit: "inside", withoutEnlargement: true})
          .webp({quality: cfg.WEBP_QUALITY}).toBuffer(),
      upright.clone().resize(16).webp({quality: 50}).toBuffer(),
    ]);
    await out.save(photo, {resumable: false, metadata: {
      contentType: "image/webp",
      cacheControl: "public, max-age=31536000, immutable",
      metadata: {blur: "data:image/webp;base64," + blur.toString("base64")},
    }});
  } catch (err) {
    console.warn("Post photo rejected:", name, err.message);
    await out.save(Buffer.alloc(0), {resumable: false, metadata: {metadata: {failed: "1"}}});
  }
  await raw.delete({ignoreNotFound: true});
};

// Runs once per uploaded original, so a post's photos are compressed at the same time.
exports.processPostPhoto = onObjectFinalized({
  region: "us-central1",
  memory: "1GiB",
  concurrency: 1,
  maxInstances: 10,
  timeoutSeconds: 60,
}, (event) => processUpload(admin.storage().bucket(event.data.bucket), event.data.name));

exports.processUpload = processUpload;
