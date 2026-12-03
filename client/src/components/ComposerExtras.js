import { useEffect, useRef } from "react";
import CoinIcon from "./Coins/CoinIcon";
import { ACCEPT, MAX_PHOTOS, photoProblem } from "../utils/postPhotos";

// Up to 4 photos. Big ones are shrunk on the phone; the server then checks them, removes location data and compresses them.
export function PhotoPicker({ photos, setPhotos, onError }) {
    const inputRef = useRef(null);
    const latest = useRef(photos);
    latest.current = photos;

    // Free the preview URLs when the composer closes
    useEffect(() => () => latest.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

    const pick = (e) => {
        const files = [...e.target.files].slice(0, MAX_PHOTOS - photos.length);
        e.target.value = "";
        const problem = files.map(photoProblem).find(Boolean);
        if (problem) onError(problem);
        const ok = files.filter((f) => !photoProblem(f));
        if (ok.length) setPhotos((prev) => [...prev, ...ok.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
    };

    const remove = (i) => setPhotos((prev) => {
        URL.revokeObjectURL(prev[i].url);
        return prev.filter((_, j) => j !== i);
    });

    return (
        <div className="composer-field">
            <span className="composer-label">Photos · {photos.length} of {MAX_PHOTOS}</span>
            <div className="composer-photos">
                {photos.map((p, i) => (
                    <div key={p.url} className="composer-photo">
                        <img src={p.url} alt={`Upload ${i + 1}`} />
                        <button type="button" onClick={() => remove(i)} aria-label={`Remove photo ${i + 1}`}>✕</button>
                    </div>
                ))}
                {photos.length < MAX_PHOTOS && (
                    <button type="button" className="composer-photo-add"
                        onClick={() => inputRef.current.click()} aria-label="Add photos">+</button>
                )}
            </div>
            <input ref={inputRef} type="file" accept={ACCEPT} multiple hidden onChange={pick} />
            <small className="composer-hint">Up to 20 MB each. Photos are compressed and their location data removed.</small>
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
                        Everyone sees the title, the first lines and blurred photos. You get <b>{price} {price === 1 ? "coin" : "coins"}</b> each time someone unlocks it.
                    </small>
                </div>
            )}
        </div>
    );
}
