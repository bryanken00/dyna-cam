import { useCallback, useEffect, useState } from "react";

/**
 * BUG-048: going to another site (Xendit's checkout, the game's page) takes a while on a
 * slow phone — the mutation is done, but the page hasn't left. `leaveTo(url)` keeps the
 * button busy until it has, so a second tap can't send another join / pay / register.
 * Back from there (the page restored from the browser's cache) makes it tappable again.
 * (Book and Booking's Pay keep their own `isRedirecting`, the same idea — BUG-027.)
 */
export const useLeavingPage = () => {
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const onShow = (event) => {
      if (event.persisted) setLeaving(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const leaveTo = useCallback((url) => {
    setLeaving(true);
    window.location.assign(url);
  }, []);

  return { leaving, leaveTo };
};
