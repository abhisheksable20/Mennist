import { useEffect, useRef } from "react";

const NEAR = 120; // px from the end that still counts as reading the latest message

// Opens a growing page at its end and follows new content, unless the reader has scrolled up.
// Give `ref` to the element that grows; call follow() to go back to following (after sending).
export default function useStickToBottom(key) {
  const ref = useRef(null);
  const stick = useRef(true);

  useEffect(() => {
    const page = document.documentElement;
    let height = page.scrollHeight;
    stick.current = true;

    // Compared with the height already followed, so content that has just arrived doesn't look like scrolling up
    const onScroll = () => {
      stick.current = height - window.scrollY - window.innerHeight < NEAR;
    };
    const observer = new ResizeObserver(() => {
      height = page.scrollHeight;
      if (stick.current) window.scrollTo({ top: height, behavior: "instant" });
    });

    observer.observe(ref.current);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, [key]);

  return { ref, follow: () => { stick.current = true; } };
}
