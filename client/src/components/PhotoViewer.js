import { useEffect } from "react";
import { createPortal } from "react-dom";

// Full-screen photo viewer. Arrow keys or the side buttons move between photos; Escape, ✕ or the backdrop closes it.
export default function PhotoViewer({ urls, index, setIndex, onClose }) {
    const count = urls.length;
    const go = (step) => setIndex((i) => (i + step + count) % count);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowRight") setIndex((i) => (i + 1) % count);
            else if (e.key === "ArrowLeft") setIndex((i) => (i - 1 + count) % count);
        };
        document.addEventListener("keydown", onKey);
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.removeEventListener("keydown", onKey);
            document.body.style.overflow = overflow;
        };
    }, [count, onClose, setIndex]);

    return createPortal(
        <div className="photo-viewer" role="dialog" aria-modal="true" aria-label={`Photo ${index + 1} of ${count}`}>
            <button type="button" className="photo-viewer-backdrop" aria-label="Close" onClick={onClose} />
            <img src={urls[index]} alt={`${index + 1} of ${count}`} />
            <button type="button" className="photo-viewer-close" aria-label="Close" onClick={onClose}>✕</button>
            {count > 1 && (
                <>
                    <button type="button" className="photo-viewer-nav is-prev" aria-label="Previous photo" onClick={() => go(-1)}>‹</button>
                    <button type="button" className="photo-viewer-nav is-next" aria-label="Next photo" onClick={() => go(1)}>›</button>
                    <span className="photo-viewer-count">{index + 1} / {count}</span>
                </>
            )}
        </div>,
        document.body
    );
}
