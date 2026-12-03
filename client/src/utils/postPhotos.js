import axios from "axios";
import { uploadChunk } from "./chunkUpload";

export const MAX_PHOTOS = 4;
const MAX_EDGE = 1600;
const TARGET_BYTES = 450 * 1024; // the server accepts up to 700 KB

const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

// Encode as WebP; browsers that can't (older Safari) give PNG back, so use JPEG there
const encode = async (canvas, quality) => {
    const webp = await toBlob(canvas, "image/webp", quality);
    return webp && webp.type === "image/webp" ? webp : toBlob(canvas, "image/jpeg", quality);
};

/*
  Shrink a picked photo to at most 1600px and re-encode it.
  Redrawing on a canvas drops all metadata, including GPS location.
*/
export async function preparePhoto(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    let blob = await encode(canvas, 0.8);
    if (blob.size > TARGET_BYTES) blob = await encode(canvas, 0.6);
    return blob;
}

// A 16px copy of the photo (about 300 bytes), shown blurred before the real photos load or unlock
export async function blurPreview(blob) {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = Math.max(1, Math.round((16 * bitmap.height) / bitmap.width));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const webp = canvas.toDataURL("image/webp", 0.5);
    return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.5);
}

// Upload the photos straight to Storage. Returns what POST /posts needs.
export async function uploadPhotos(blobs) {
    const { data } = await axios.post(`${process.env.REACT_APP_API_URL}/post-photos`, {
        sizes: blobs.map((b) => b.size),
        type: blobs[0].type,
    });
    await Promise.all(blobs.map(async (blob, i) => {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        await uploadChunk(data.uploadUrls[i], bytes, 0, bytes.length);
    }));
    return { draft: data.draft, blur: await blurPreview(blobs[0]) };
}
