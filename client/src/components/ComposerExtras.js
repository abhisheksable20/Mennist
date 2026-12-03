import { useEffect, useRef } from "react";
import CoinIcon from "./Coins/CoinIcon";
import { MAX_PHOTOS, preparePhoto } from "../utils/postPhotos";

// Up to 4 photos. Each is shrunk (and its location data removed) as soon as it's picked.
export function PhotoPicker({ photos, setPhotos, busy, setBusy, onError }) {
    const inputRef = useRef(null);
    const latest = useRef(photos);
    latest.current = photos;

    // Free the preview URLs when the composer closes
    useEffect(() => () => latest.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

    const pick = async (e) => {
        const files = [...e.target.files].slice(0, MAX_PHOTOS - photos.length);
        e.target.value = "";
        if (!files.length) return;
        setBusy(true);
        try {
            const blobs = await Promise.all(files.map(preparePhoto));
            setPhotos((prev) => [...prev, ...blobs.map((blob) => ({ blob, url: URL.createObjectURL(blob) }))]);
        } catch {
            onError("That photo couldn't be opened. Try a JPG or PNG.");
        } finally {
            setBusy(false);
        }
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
                    <button type="button" className="composer-photo-add" disabled={busy}
                        onClick={() => inputRef.current.click()} aria-label="Add photos">
                        {busy ? "…" : "+"}
                    </button>
                )}
            </div>
            <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={pick} />
            <small className="composer-hint">Location data is removed from photos before upload.</small>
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
