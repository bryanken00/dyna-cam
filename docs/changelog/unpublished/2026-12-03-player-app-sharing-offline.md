---
type: improved
impact: minor
audience: user
ref: CR-058
---

A venue's booking link, a tournament or an Open Play session shared on Messenger or Facebook now
previews with that venue's or event's name, picture and date. Each page of the player app has its
own tab title, the app opens quickly on weak signal and shows a friendly "You're offline" page with
Try again when there's no connection, and a new version is offered with a "Reload" button instead
of reloading by itself. A large phone photo can now be set as a profile picture, and Discover and
Play load less on mobile data.

## Dev notes

- back/: new no-login `GET /api/v1/og/book/:bookingToken`, `/api/v1/og/events/:publicToken`,
  `/api/v1/og/open-play/:playToken` — an HTML page with Open Graph / Twitter tags for link-preview
  crawlers (`controllers/v1/og/og.controller.js`, `utils/linkPreview.js`); unknown links get the
  generic tags (200). Rate limit `RATE_LIMIT_OG_POINTS` per IP per minute (default 60). The bot
  filter in `config/express.js` lets any crawler read `/api/v1/og/*` only. The venue logo in a
  preview is a signed link with a 30-day window (`signUploadUrl(path, { ttlSeconds })`).
- nginx (deploy step): add the `map $http_user_agent $link_preview_bot`, the
  `/(book|events|open-play)/…` location and the internal `/__og/` location to the player app's
  server block, and serve `/sw.js` + `/workbox-*.js` with `Cache-Control: no-cache` — see
  docs/cloud-deployment-runbook.md §nginx "Link previews and the service worker (CR-058)". Then
  check a link in Facebook's Sharing Debugger.
- web-app/: set `VITE_PUBLIC_URL` (the player app's own https address) in `.env.production` for
  the default preview picture in `index.html`.
- web-app/: new dev dependency `vite-plugin-pwa` 2.0.0 (Workbox 7.4, generateSW): `dist/sw.js`,
  `dist/workbox-*.js`, `dist/offline.html`. Precaches JS/CSS, icons and Latin fonts (~1.25 MB);
  page loads are network-only with the offline page as fallback; `/api/*` and `/public/uploads/*`
  are never cached. No service worker in `npm run dev`.
- web-app/: `usePageTitle()` on every page; profile photo resized to ~1024 px before upload
  (`utils/imageResize.js`); lazy, sized venue logos; the Play tab's first load is 4 requests when the player has nothing to come and the history is off screen (up to 8 otherwise)
  instead of 9 (Book again / Following and Open Play history load when scrolled to; hosting lists
  only with a booking still to come).
