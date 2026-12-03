import { useEffect } from "react";

import { APP_NAME } from "../components/brand/appName";

/**
 * CR-058: the browser tab's title for a page — "<title> · DGSports", or just the
 * app's name while the page has none yet (e.g. a venue's name still loading).
 * Parts are joined with " · ", so `usePageTitle("Book", venueName)` gives
 * "Book · Smash Point BGC · DGSports"; empty parts are left out.
 */
export const usePageTitle = (...parts) => {
  const title = parts.filter(Boolean).join(" · ");
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
  }, [title]);
};
