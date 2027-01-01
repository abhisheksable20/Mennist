import { useContext } from "react";
import { useNavigate } from "react-router-dom";
import PostContext from "../context/posts/postContext";
import PostingContext from "../context/posts/postingContext";
import { CloseIcon } from "./icons";
import RefusedNote from "./RefusedNote";

// Shows a vibe with photos or a video posting in the background, with one progress bar for the whole post
function PostingCard() {
    const { posting, startPosting, cancelPosting } = useContext(PostingContext);
    const { setContent, setContentType } = useContext(PostContext);
    const navigate = useNavigate();
    if (!posting) return null;

    const { status, percent, secondsLeft, count, video, thumb, error, refused, text } = posting;
    const failed = status === "failed";
    const processing = status === "processing";
    const what = video ? "Video" : `${count} ${count === 1 ? "photo" : "photos"}`;
    let detail = `${what} · Getting ready`;
    if (status === "uploading") detail = `${what} · ${percent}%${secondsLeft ? ` · about ${secondsLeft} s left` : ""}`;
    if (status === "finishing") detail = "Checking your post. This takes a few seconds.";
    if (processing) detail = "Your video is uploaded and being prepared. We'll notify you when it's live.";
    let heading = "Posting your vibe…";
    if (failed) heading = "Your vibe wasn't posted";
    if (processing) heading = "Almost there";

    // Back to the composer with what they wrote
    const editText = () => {
        setContentType(0);
        setContent(text);
        cancelPosting();
        navigate("/submit-secret");
    };

    return (
        <section className={`posting-card ${failed ? "is-failed" : ""}`} aria-label="Posting your vibe">
            <div className="posting-row">
                {video
                    // #t=0.1 makes phones show the first frame instead of a blank box
                    ? <video className="posting-thumb" src={`${thumb}#t=0.1`} muted playsInline preload="metadata" />
                    : <img className="posting-thumb" src={thumb} alt="" />}
                <div className="posting-text">
                    <strong>{heading}</strong>
                    {!refused && <span role={failed ? "alert" : undefined}>{failed ? error : detail}</span>}
                </div>
                {status !== "finishing" && !failed && (
                    <button type="button" className="posting-x" aria-label={processing ? "Close" : "Cancel posting"} onClick={cancelPosting}>
                        <CloseIcon />
                    </button>
                )}
            </div>
            {refused && <RefusedNote refused={refused} what="vibe" />}
            {failed ? (
                <div className="posting-actions">
                    <button type="button" className="posting-remove" onClick={cancelPosting}>Remove</button>
                    {refused
                        ? <button type="button" className="posting-retry" onClick={editText}>Edit text</button>
                        : <button type="button" className="posting-retry" onClick={() => startPosting()}>Try again</button>}
                </div>
            ) : (
                <div className="posting-bar" role="progressbar" aria-label="Posting progress"
                    aria-valuenow={percent} aria-valuemin="0" aria-valuemax="100">
                    <div style={{ width: `${percent}%` }} />
                </div>
            )}
        </section>
    );
}

export default PostingCard;
