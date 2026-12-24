import { useEffect, useRef } from "react";

// Close a menu on a press outside `ref` or Escape; listeners exist only while it's open
export default function useDismiss(ref, open, onClose) {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const onEvent = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : !ref.current.contains(e.target)) close.current();
    };
    document.addEventListener("pointerdown", onEvent);
    document.addEventListener("keydown", onEvent);
    return () => {
      document.removeEventListener("pointerdown", onEvent);
      document.removeEventListener("keydown", onEvent);
    };
  }, [ref, open]);
}
