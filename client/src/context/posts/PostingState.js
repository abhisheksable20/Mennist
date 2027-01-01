import PostingContext from "./postingContext";
import { useState, useRef, useEffect } from "react";
import axios from "axios";
import { uploadPhotos } from "../../utils/postPhotos";
import { uploadVideo } from "../../utils/postVideo";
import { refusalOf } from "../../components/RefusedNote";

// Share of the single progress bar each step gets: getting photos ready, uploading, finishing on the server
const PREP = 0.1;
const UPLOAD = 0.8;

// Posts vibes with photos or a video in the background. Apart from PostState, because its progress
// changes with every percent and would redraw the whole feed.
const PostingState = ({ showReward, refreshFeed, children }) => {
    // { status: "preparing" | "uploading" | "finishing" | "processing" | "failed", percent, secondsLeft, count, video, thumb, error, refused, text }
    // "processing": the video is up and the server is making it; the post appears when it's ready.
    const [posting, setPosting] = useState(null);
    const postingJobRef = useRef(null); // {title, content, price, files | video, thumb}, kept for "Try again"; draft once uploaded
    const postingAbortRef = useRef(null);

    const clearPostingJob = () => {
        if (postingJobRef.current) URL.revokeObjectURL(postingJobRef.current.thumb);
        postingJobRef.current = null;
        postingAbortRef.current = null;
        setPosting(null);
    }

    /*
      Post a vibe with photos or a video in the background so the user can keep using the app.
      Called with a new job, or with nothing to try the last failed one again.
    */
    const startPosting = async (job = postingJobRef.current) => {
        if (!job) return;
        // A new post replaces the card of the last one: free its preview
        if (postingJobRef.current && postingJobRef.current !== job) URL.revokeObjectURL(postingJobRef.current.thumb);
        postingJobRef.current = job;
        const controller = new AbortController();
        postingAbortRef.current = controller;
        const base = job.video ? { video: true, thumb: job.thumb } : { count: job.files.length, thumb: job.thumb };
        setPosting({ ...base, status: "preparing", percent: 0 });

        let uploadStart = 0;
        let lastPercent = -1;
        const onProgress = (sent, total) => {
            const now = Date.now();
            if (!uploadStart) uploadStart = now;
            const percent = Math.round(100 * (PREP + UPLOAD * sent / total));
            if (percent === lastPercent) return; // one render per percent
            lastPercent = percent;
            const elapsed = now - uploadStart;
            const secondsLeft = sent && elapsed > 1000 ? Math.ceil((total - sent) * elapsed / sent / 1000) : null;
            setPosting({ ...base, status: "uploading", percent, secondsLeft });
        };

        try {
            // A retry after the upload sends the same draft: no second upload, and the server makes one post from it
            if (!job.draft) {
                const upload = job.video ? uploadVideo(job.video, { onProgress, signal: controller.signal })
                    : uploadPhotos(job.files, { onProgress, signal: controller.signal });
                job.draft = (await upload).draft;
            }
            // Everything is up; the server checks and compresses it now. Too late to cancel.
            postingAbortRef.current = null;
            setPosting({ ...base, status: "finishing", percent: Math.round(100 * (PREP + UPLOAD)) });
            const data = { title: job.title, content: job.content, draft: job.draft };
            if (job.price) data.price = job.price;
            if (job.repliesOff) data.repliesOff = true;
            const result = await axios.post(`${process.env.REACT_APP_API_URL}/posts`, data).then((res) => res.data, (err) => {
                // An earlier try did go through; only its answer was lost
                if (err.response?.data?.code === "DRAFT_USED") return { processing: !!job.video };
                throw err;
            });
            showReward(result);
            if (result.processing) {
                // The video is made on the server; a notification says when the post is live
                const done = { thumb: job.thumb }; // only the preview is kept, for the card
                postingJobRef.current = done;
                setPosting({ ...base, status: "processing", percent: 100 });
                // Hide the card after a while unless it was closed or another post started
                setTimeout(() => postingJobRef.current === done && clearPostingJob(), 8000);
                return;
            }
            clearPostingJob();
            refreshFeed();
        }
        catch (err) {
            if (controller.signal.aborted) return; // cancelled: cancelPosting already cleared it
            // The server can't use these files: the next try uploads them again
            const refused = refusalOf(err);
            if (["BAD_DRAFT", "BAD_PHOTO", "UPLOAD_INCOMPLETE"].includes(err.response?.data?.code)) job.draft = null;
            setPosting({
                ...base, status: "failed",
                // Not shared as it is: the card offers to change the text instead of trying again
                ...(refused && { refused, text: { title: job.title, content: job.content } }),
                error: err.response?.status === 401
                    ? "Your session expired. Start a new session, then try again."
                    : err.response?.data?.message || (err.response ? "Something went wrong. Please try again." : "Your connection dropped. Try again to finish posting."),
            });
        }
    }

    // Stop the upload (or drop a failed post). Nothing is posted.
    const cancelPosting = () => {
        postingAbortRef.current?.abort();
        clearPostingJob();
    }

    // Leaving the site mid-upload would lose the post, so ask first
    const busy = !!posting && posting.status !== "failed" && posting.status !== "processing";
    useEffect(() => {
        if (!busy) return;
        const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [busy]);

    return (
        <PostingContext.Provider value={{ posting, busy, startPosting, cancelPosting }}>
            {children}
        </PostingContext.Provider>
    )
}

export default PostingState
