import axios from "axios";
import { uploadChunk } from "./chunkUpload";

// Same limits as functions/config/posts.js (the server checks them again on the real file)
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
export const MAX_VIDEO_SECONDS = 60;
export const VIDEO_ACCEPT = "video/mp4,video/quicktime,video/webm";
const VIDEO_EXT = /\.(mp4|m4v|mov|webm)$/i; // some phones give videos no type

/*
  Check a picked video: {problem} if it can't be used, else {seconds} (null if this browser can't tell).
  Reads only the video's header, never the whole file; when the length is unknown the server decides.
*/
export async function checkVideo(file) {
    if (!VIDEO_ACCEPT.split(",").includes(file.type) && !VIDEO_EXT.test(file.name)) return { problem: "Only MP4, MOV and WebM videos can be added." };
    if (file.size > MAX_VIDEO_BYTES) return { problem: "Videos can be up to 200 MB." };
    const seconds = await videoSeconds(file);
    if (seconds > MAX_VIDEO_SECONDS + 0.5) return { problem: `Videos can be up to ${MAX_VIDEO_SECONDS} seconds. This one is ${Math.round(seconds)} s.` };
    return { seconds };
}

function videoSeconds(file) {
    return new Promise((resolve) => {
        const video = document.createElement("video");
        const url = URL.createObjectURL(file);
        const done = (value) => {
            clearTimeout(timer);
            video.removeAttribute("src");
            video.load(); // let go of the file
            URL.revokeObjectURL(url);
            resolve(value);
        };
        const timer = setTimeout(() => done(null), 5000);
        video.preload = "metadata";
        video.muted = true;
        video.onloadedmetadata = () => done(Number.isFinite(video.duration) ? video.duration : null);
        video.onerror = () => done(null);
        video.src = url;
    });
}

// Round once, then split: 59.7 s is "1:00", not "0:00"
export const formatSeconds = (s) => {
    const t = Math.round(s);
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

/*
  Upload the original straight to Storage, streamed from disk. The server makes the 720p version.
  onProgress(sentBytes, totalBytes); signal cancels.
*/
export async function uploadVideo(file, { onProgress, signal } = {}) {
    const { data } = await axios.post(`${process.env.REACT_APP_API_URL}/post-video`, { size: file.size }, { signal });
    let sent = 0;
    await uploadChunk(data.uploadUrl, file, 0, file.size, {
        signal,
        // never step back when a retry resumes from what GCS kept
        onProgress: onProgress && ((n) => onProgress((sent = Math.max(sent, n)), file.size)),
    });
    return { draft: data.draft };
}
