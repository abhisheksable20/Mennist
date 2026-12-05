import { useContext } from "react";
import PostContext from "../context/posts/postContext";

// Shows a vibe with photos posting in the background, with one progress bar for the whole post
function PostingCard() {
    const { posting, startPosting, cancelPosting } = useContext(PostContext);
    if (!posting) return null;

    const { status, percent, secondsLeft, count, thumb, error } = posting;
    const failed = status === "failed";
    const photos = `${count} ${count === 1 ? "photo" : "photos"}`;
    let detail = `${photos} · Getting photos ready`;
    if (status === "uploading") detail = `${photos} · ${percent}%${secondsLeft ? ` · about ${secondsLeft} s left` : ""}`;
    if (status === "finishing") detail = "Checking your post. This takes a few seconds.";

    return (
        <section className={`posting-card ${failed ? "is-failed" : ""}`} aria-label="Posting your vibe">
            <div className="posting-row">
                <img className="posting-thumb" src={thumb} alt="" />
                <div className="posting-text">
                    <strong>{failed ? "Your vibe wasn't posted" : "Posting your vibe…"}</strong>
                    <span role={failed ? "alert" : undefined}>{failed ? error : detail}</span>
                </div>
                {status !== "finishing" && !failed && (
                    <button type="button" className="posting-x" aria-label="Cancel posting" onClick={cancelPosting}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                    </button>
                )}
            </div>
            {failed ? (
                <div className="posting-actions">
                    <button type="button" className="posting-remove" onClick={cancelPosting}>Remove</button>
                    <button type="button" className="posting-retry" onClick={() => startPosting()}>Try again</button>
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
