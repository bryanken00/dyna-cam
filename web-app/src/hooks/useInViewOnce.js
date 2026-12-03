import { useEffect, useState } from "react";

/**
 * CR-058: whether an element has come (near) into view yet — once true it stays
 * true. For loading a page's lower sections only when the player scrolls to them.
 *
 *   const [ref, seen] = useInViewOnce();
 *   <div ref={ref}>…</div>
 *
 * Without IntersectionObserver (very old browsers) it's true at once.
 */
export const useInViewOnce = ({ rootMargin = "100px" } = {}) => {
  const [node, setNode] = useState(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");

  useEffect(() => {
    if (seen || !node) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, seen, rootMargin]);

  // A callback ref: the observer starts once the element is on the page
  return [setNode, seen];
};
