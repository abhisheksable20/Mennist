import PostContext from "./postContext";
import { useState, useRef, useCallback, useContext, useEffect } from "react";
import axios from "axios";
import CoinsContext from "../coins/CoinsContext";
import { uploadPhotos } from "../../utils/postPhotos";
import { uploadVideo } from "../../utils/postVideo";

// Share of the single progress bar each step gets: getting photos ready, uploading, finishing on the server
const PREP = 0.1;
const UPLOAD = 0.8;

const PostState = (props) => {
    const [posts, setPosts] = useState([]);
    const [hasNext, setHasNext] = useState(true);
    const [content, setContent] = useState({ title: "", content: "" });
    const [loading, setLoading] = useState(false);
    // State to set content type
    // 0 Vibe (Default)
    // 1 Echo
    const [contentType, setContentType] = useState(0);
    const [similarPosts, setSimilarPosts] = useState([]);
    const coinsContext = useContext(CoinsContext);

    const isFetchingRef = useRef(false);
    const isSimilarPostsFetchingRef = useRef(false);
    const lastTimestampRef = useRef(Date.now());
    const fetchURLRef = useRef(null);
    const abortControllerRef = useRef(null);
    const abortSimilarPostsControllerRef = useRef(null);

    // A vibe with photos or a video posting in the background:
    // { status: "preparing" | "uploading" | "finishing" | "processing" | "failed", percent, secondsLeft, count, video, thumb, error }
    // "processing": the video is up and the server is making it; the post appears when it's ready.
    const [posting, setPosting] = useState(null);
    const postingJobRef = useRef(null); // {title, content, price, files | video, thumb}, kept for "Try again"; draft once uploaded
    const postingAbortRef = useRef(null);

    const PAGE_SIZE = 10;

    // Fetch all the post from the server for home page
    const getAllPosts = async (url = fetchURLRef.current, timestamp = lastTimestampRef.current) => {
        if (isFetchingRef.current) return;
        if (!url) return;

        isFetchingRef.current = true;
        setLoading(true);

        if (abortControllerRef.current)
            abortControllerRef.current.abort();

        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
            const data = (await axios.get(`${url}?endAt=${timestamp - 1}`, { signal: controller.signal })).data;
            // A bad or empty answer ends the list instead of crashing the page
            const items = Array.isArray(data?.postsData) ? data.postsData : [];
            setPosts((prev) => [...prev, ...items]);

            lastTimestampRef.current = Number.isFinite(data?.lastTimestamp) ? data.lastTimestamp : -1;
            // No new posts to fetch stop here
            if (items.length < PAGE_SIZE) {
                setHasNext(false);
            }

        }
        catch (fetchError) {
            // Ignore intentional cancellations (AbortController)
            if (axios.isCancel(fetchError)) return;
            console.log("Fetching error: ", fetchError)
            setHasNext(false);
            throw fetchError

        } finally {
            isFetchingRef.current = false;
            setLoading(false);
        }
    }

    // Fetch similar posts according to their category
    const fetchSimilarPosts = useCallback(async (category, currentPostId) => {
        if (!category) {
            setSimilarPosts([]);
            return;
        }

        if (abortSimilarPostsControllerRef.current) {
            abortSimilarPostsControllerRef.current.abort();
        }

        const controller = new AbortController();
        abortSimilarPostsControllerRef.current = controller;
        isSimilarPostsFetchingRef.current = true;

        try {
            const data = (
                await axios.get(
                    `${process.env.REACT_APP_API_URL}/suggestPost/${category}`,
                    { signal: controller.signal }
                )
            ).data;

            if (controller.signal.aborted) return;

            if (data) {
                const filteredSimilarPosts = data.filter(
                    (post) => post.id !== currentPostId
                );

                setSimilarPosts(filteredSimilarPosts);
            }
        } catch (error) {
            if (!axios.isCancel(error)) {
                console.error("Failed to load similar posts:", error);
            }
        } finally {
            if (abortSimilarPostsControllerRef.current === controller) {
                isSimilarPostsFetchingRef.current = false;
            }
        }
    }, []);

    // Reset the value for Re-Fetch the data
    const resetPostFetching = async (activeState) => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }

        isFetchingRef.current = false;

        let newUrl = ""
        const timestamp = Date.now();

        // Fetch all the posts
        if (activeState === 0) {
            newUrl = `${process.env.REACT_APP_API_URL}/posts`
        }
        // Fetch user specific posts
        else if (activeState === 1) {
            newUrl = `${process.env.REACT_APP_API_URL}/user/posts`
        }


        fetchURLRef.current = newUrl;
        lastTimestampRef.current = timestamp;

        setPosts([]);
        setHasNext(true);

        // Fetch posts from local storage
        if (activeState === 2) {
            const savedPosts = JSON.parse(localStorage.getItem("savedPosts")) || [];
            setPosts(savedPosts);
            setHasNext(false);
            return;
        }

        await getAllPosts(newUrl, timestamp);
    }

    // Reload the feed tab the user last had open, so a new post shows at the top
    const refreshFeed = () => {
        let tab = 0;
        try { tab = Number(sessionStorage.getItem("postsActiveFilter")) || 0; } catch { /* default tab */ }
        if (tab !== 2) resetPostFetching(tab).catch(() => {});
    }

    const showReward = (data) => {
        if (coinsContext && data && data.coins) coinsContext.showStreakReward(data.coins);
    }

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
            if (["BAD_DRAFT", "BAD_PHOTO", "UPLOAD_INCOMPLETE"].includes(err.response?.data?.code)) job.draft = null;
            setPosting({
                ...base, status: "failed",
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
    const busy = posting && posting.status !== "failed" && posting.status !== "processing";
    useEffect(() => {
        if (!busy) return;
        const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [busy]);

    // Submit post from user
    // Submiting both vibe and echo
    // extra: {price, repliesOff}, for vibes only
    const submitPost = async (extra = {}) => {
        try {
            // Validated data for submitting to the server
            const data = {}
            let subApi = "";
            // Submit vibe
            if (contentType === 0) {
                Object.assign(data, extra);
                data.title = content.title;
                data.content = content.content;
                subApi = "posts"
            }

            // Submit Echo
            if (contentType === 1) {
                data.echo = content.content;
                subApi = "echoes/submitEcho"
            }

            const response = await axios.post(`${process.env.REACT_APP_API_URL}/${subApi}`, data)
            // Posts may earn Sakesnake Coins for the daily streak
            if (contentType === 0) {
                showReward(response.data);
                refreshFeed();
            }
            setContent({
                title: "",
                content: ""
            });
        }

        catch (submitError) {
            throw submitError;
        }
    }

    return (
        <PostContext.Provider value={{
            posts, hasNext, content, loading, similarPosts, contentType, posting,
            setContent, getAllPosts, submitPost, resetPostFetching, fetchSimilarPosts, setContentType,
            startPosting, cancelPosting
        }}>
            {props.children}
        </PostContext.Provider>
    )
}

export default PostState
