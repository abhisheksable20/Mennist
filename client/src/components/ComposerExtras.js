import { useEffect, useRef, useState } from "react";
import CoinIcon from "./Coins/CoinIcon";
import { ACCEPT, MAX_PHOTOS, photoProblem } from "../utils/postPhotos";
import { VIDEO_ACCEPT, checkVideo, formatSeconds } from "../utils/postVideo";
import { ImageIcon, VideoIcon } from "./icons";

/*
  Up to 4 photos, or one video of up to 60 s. Big photos are shrunk on the phone; the server
  checks everything, removes location data and compresses it.
  video: {file, url, seconds} or null
*/
export function MediaPicker({ photos, setPhotos, video, setVideo, onError }) {
    const photoInput = useRef(null);
    const videoInput = useRef(null);
    const [checking, setChecking] = useState(false);
    const latest = useRef({ photos, video });
    latest.current = { photos, video };

    // Free the preview URLs when the composer closes
    useEffect(() => () => {
        latest.current.photos.forEach((p) => URL.revokeObjectURL(p.url));
        if (latest.current.video) URL.revokeObjectURL(latest.current.video.url);
    }, []);

    const pickPhotos = (e) => {
        const files = [...e.target.files].slice(0, MAX_PHOTOS - photos.length);
        e.target.value = "";
        const problem = files.map(photoProblem).find(Boolean);
        if (problem) onError(problem);
        const ok = files.filter((f) => !photoProblem(f));
        if (ok.length) setPhotos((prev) => [...prev, ...ok.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
    };

    const pickVideo = async (e) => {
        const file = e.target.files[0];
        e.target.value = "";
        if (!file) return;
        setChecking(true);
        const { problem, seconds } = await checkVideo(file);
        setChecking(false);
        if (problem) return onError(problem);
        setVideo({ file, url: URL.createObjectURL(file), seconds });
    };

    const removePhoto = (i) => setPhotos((prev) => {
        URL.revokeObjectURL(prev[i].url);
        return prev.filter((_, j) => j !== i);
    });

    const removeVideo = () => {
        URL.revokeObjectURL(video.url);
        setVideo(null);
    };

    const label = video ? "Video · 1 of 1" : photos.length ? `Photos · ${photos.length} of ${MAX_PHOTOS}` : "Photos or a video";
    return (
        <div className="composer-field">
            <span className="composer-label">{label}</span>
            <div className="composer-photos">
                {photos.map((p, i) => (
                    <div key={p.url} className="composer-photo">
                        <img src={p.url} alt={`Upload ${i + 1}`} />
                        <button type="button" onClick={() => removePhoto(i)} aria-label={`Remove photo ${i + 1}`}>✕</button>
                    </div>
                ))}
                {video && (
                    <div className="composer-photo">
                        {/* #t=0.1 makes phones show the first frame instead of a blank box */}
                        <video src={`${video.url}#t=0.1`} muted playsInline preload="metadata" aria-label="Your video" />
                        {video.seconds && <span className="composer-video-time">{formatSeconds(video.seconds)}</span>}
                        <button type="button" onClick={removeVideo} aria-label="Remove video">✕</button>
                    </div>
                )}
                {!video && photos.length < MAX_PHOTOS && (
                    <button type="button" className="composer-photo-add has-label"
                        onClick={() => photoInput.current.click()} aria-label="Add photos">
                        <ImageIcon size={20} />
                        <span>{photos.length ? "Add" : "Photo"}</span>
                    </button>
                )}
                {!video && !photos.length && (
                    <button type="button" className="composer-photo-add has-label" disabled={checking}
                        onClick={() => videoInput.current.click()} aria-label="Add a video">
                        <VideoIcon size={20} />
                        <span>{checking ? "Checking…" : "Video"}</span>
                    </button>
                )}
            </div>
            <input ref={photoInput} type="file" accept={ACCEPT} multiple hidden onChange={pickPhotos} />
            <input ref={videoInput} type="file" accept={VIDEO_ACCEPT} hidden onChange={pickVideo} />
            <small className="composer-hint">
                {video ? "Your video is compressed to 720p and its location data removed."
                    : photos.length ? `Up to ${MAX_PHOTOS} photos, 20 MB each. Location data is removed.`
                        : `Up to ${MAX_PHOTOS} photos (20 MB each) or one video (60 s, 200 MB). Location data is removed.`}
            </small>
        </div>
    );
}

// Replies on or off. It can be changed later on the post itself.
export function RepliesPicker({ off, setOff }) {
    return (
        <div className="composer-field">
            <span className="composer-label">Anonymous replies</span>
            <div className="composer-seg" role="group" aria-label="Replies on or off">
                <button type="button" aria-pressed={!off} onClick={() => setOff(false)}>On<small>Anyone can reply</small></button>
                <button type="button" aria-pressed={off} onClick={() => setOff(true)}>Off<small>Just share it</small></button>
            </div>
        </div>
    );
}

// Free or paid. Paid posts need a Ritzz streak (the wallet says how long).
export function PricePicker({ price, setPrice, paidPosts }) {
    if (!paidPosts) return null;
    const isPaid = price > 0;
    const canCreate = paidPosts.canCreate;

    return (
        <div className="composer-field">
            <span className="composer-label">Who can read it</span>
            <div className="composer-seg" role="group" aria-label="Free or paid">
                <button type="button" aria-pressed={!isPaid} onClick={() => setPrice(0)}>
                    Free<small>Everyone</small>
                </button>
                <button type="button" className="is-paid" aria-pressed={isPaid} disabled={!canCreate}
                    onClick={() => setPrice(paidPosts.prices[2] || paidPosts.prices[0])}>
                    Paid<small>{canCreate ? "Unlock with coins" : `Needs a ${paidPosts.minStreak}-day Ritzz`}</small>
                </button>
            </div>

            {isPaid && (
                <div className="composer-price">
                    <span className="composer-label">Price to unlock</span>
                    <div className="composer-prices">
                        {paidPosts.prices.map((p) => (
                            <button key={p} type="button" aria-pressed={price === p} onClick={() => setPrice(p)}>
                                <CoinIcon size={14} />{p}
                            </button>
                        ))}
                    </div>
                    <small className="composer-hint">
                        Everyone sees the title, the first lines and a blurred preview. You get <b>{price} {price === 1 ? "coin" : "coins"}</b> each time someone unlocks it.
                    </small>
                </div>
            )}
        </div>
    );
}
