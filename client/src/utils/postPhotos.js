import axios from "axios";
import { uploadChunk } from "./chunkUpload";

export const MAX_PHOTOS = 4;
export const MAX_BYTES = 20 * 1024 * 1024; // the server compresses each photo after upload
// Listing the types (not image/*) makes iPhones send HEIC photos as JPEG
export const ACCEPT = "image/jpeg,image/png,image/webp";

// Why a picked file can't be used, or null if it's fine
export const photoProblem = (file) => {
    if (!ACCEPT.split(",").includes(file.type)) return "Only JPG, PNG and WebP photos can be added.";
    if (file.size > MAX_BYTES) return "Photos can be up to 20 MB.";
    return null;
};

// Upload the original photos straight to Storage. The server checks and compresses them.
export async function uploadPhotos(files) {
    const { data } = await axios.post(`${process.env.REACT_APP_API_URL}/post-photos`, {
        sizes: files.map((f) => f.size),
    });
    await Promise.all(files.map(async (file, i) => {
        const bytes = new Uint8Array(await file.arrayBuffer());
        await uploadChunk(data.uploadUrls[i], bytes, 0, bytes.length);
    }));
    return { draft: data.draft };
}
