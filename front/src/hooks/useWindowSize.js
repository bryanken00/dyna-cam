import { useState, useEffect } from "react";

const readSize = () => ({ width: window.innerWidth, height: window.innerHeight });

/**
 * The window's size, updated at most once per animation frame while it's being resized
 * (BUG-049: a drag fired a re-render of the whole layout on every resize event).
 */
export const useWindowSize = () => {
  const [windowSize, setWindowSize] = useState(readSize);

  useEffect(() => {
    let frame = 0;
    const handleResize = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const next = readSize();
        setWindowSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
      });
    };

    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return windowSize;
};
