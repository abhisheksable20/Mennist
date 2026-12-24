import { useCallback, useEffect } from "react";
import { createPortal } from "react-dom";

// Full-screen photo viewer. Arrow keys or the side buttons move between photos; Escape, ✕ or the backdrop closes it.
export default function PhotoViewer({ urls, index, setIndex, onClose }) {
    const count = urls.length;
    const go = useCallback((step) => setIndex((i) => (i + step + count) % count), [count, setIndex]);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowRight") go(1);
            else if (e.key === "ArrowLeft") go(-1);
        };
        document.addEventListener("keydown", onKey);
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.removeEventListener("keydown", onKey);
            document.body.style.overflow = overflow;
        };
    }, [go, onClose]);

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
