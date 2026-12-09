import { useEffect, useRef, useState } from "react";

/** "2026-12-09 14:42:26" (Manila, as the API sends it) → ms since epoch, whatever the phone's zone. */
const manilaTime = (local) => (local ? Date.parse(`${String(local).replace(" ", "T")}+08:00`) : null);

/**
 * CR-064: the seconds left until `payBy` (a booking's pay-by time), ticking each second;
 * null without one. `onZero` runs once when it reaches 0 (the page reloads the booking,
 * which the API has released by then).
 */
export const usePayCountdown = (payBy, onZero) => {
  const deadline = manilaTime(payBy);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  const left = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
  const firedFor = useRef(null);
  useEffect(() => {
    if (left !== 0 || !deadline || firedFor.current === deadline) return;
    firedFor.current = deadline;
    onZero?.();
  }, [left, deadline, onZero]);
  return left;
};
