import axios from "axios";
import { uploadChunk } from "./chunkUpload";

export const MAX_PHOTOS = 4;
export const MAX_BYTES = 20 * 1024 * 1024; // checked on the original; most are shrunk before upload
// Listing the types (not image/*) makes iPhones send HEIC photos as JPEG
export const ACCEPT = "image/jpeg,image/png,image/webp";

// Why a picked file can't be used, or null if it's fine
export const photoProblem = (file) => {
    if (!ACCEPT.split(",").includes(file.type)) return "Only JPG, PNG and WebP photos can be added.";
    if (file.size > MAX_BYTES) return "Photos can be up to 20 MB.";
    return null;
};

const SEND_EDGE = 2048; // big enough for the server's 1080x1350, small enough to upload fast
const SEND_IF_OVER = 1.5 * 1024 * 1024;

const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/*
  Lightly shrink a big photo before upload so it goes up in a second or two on mobile data.
  The server still checks and compresses it; this only saves upload time and data.
  Small photos, and anything the browser can't redraw, are sent as they are.
*/
export async function shrinkForUpload(file) {
    try {
        const bitmap = await createImageBitmap(file); // already turned upright by the browser
        const scale = Math.min(1, SEND_EDGE / Math.max(bitmap.width, bitmap.height));
        if (scale === 1 && file.size <= SEND_IF_OVER) {
            bitmap.close();
            return file;
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        // WebP where the browser can make it (older Safari gives PNG back), JPEG otherwise
        let blob = await toBlob(canvas, "image/webp", 0.9);
        if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", 0.9);
        return blob && blob.size < file.size ? blob : file;
    } catch {
        return file;
    }
}

/*
  Shrink the photos, then upload them straight to Storage. The server checks and compresses them.
  onProgress(sentBytes, totalBytes) covers all photos together; signal cancels everything.
*/
export async function uploadPhotos(picked, { onProgress, signal } = {}) {
    const files = await Promise.all(picked.map(shrinkForUpload));
    const sizes = files.map((f) => f.size);
    const { data } = await axios.post(`${process.env.REACT_APP_API_URL}/post-photos`, { sizes }, { signal });
    const total = sizes.reduce((a, b) => a + b, 0);
    const sent = sizes.map(() => 0);
    await Promise.all(files.map(async (file, i) => {
        const bytes = new Uint8Array(await file.arrayBuffer());
        await uploadChunk(data.uploadUrls[i], bytes, 0, bytes.length, {
            signal,
            // never step back when a retry resumes from what GCS kept
            onProgress: onProgress && ((n) => {
                sent[i] = Math.max(sent[i], n);
                onProgress(sent.reduce((a, b) => a + b, 0), total);
            }),
        });
    }));
    return { draft: data.draft };
}
