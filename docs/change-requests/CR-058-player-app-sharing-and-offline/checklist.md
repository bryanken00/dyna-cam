# CR-058 · Player app: better shared links, works on weak signal, lighter pages — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered

## Build

- [x] API (or server) route that returns `index.html` with `og:title`, `og:description`, `og:image`, `twitter:card` for `/book/:token`, `/events/:key`, `/open-play/:token` (public fields only; unknown token → generic tags); tests for each and for an unknown token — 2026-12-03: `GET /api/v1/og/book|events|open-play/:token` (`controllers/v1/og/og.controller.js`, `utils/linkPreview.js`): a small HTML page with og:* / twitter:* tags (not index.html — crawlers need only the tags), every value escaped, no business IDs; same visibility rules as the public endpoints (booking lookup reused); unknown / off / malformed / Draft / Deleted → generic tags, 200; picture = the venue's logo as a 30-day signed link (`signUploadUrl(…, { ttlSeconds })`), else the app icon; 60/min per IP (`RATE_LIMIT_OG_POINTS`); the API's bot filter lets any crawler read `/api/v1/og/*` only. `tests/link-preview.test.js` (7 tests)
- [x] nginx: send those three paths to it only for link-preview bots (user-agent match); players get the normal app; runbook updated — 2026-12-03: `map $http_user_agent $link_preview_bot` + a `location` for the three paths that rewrites crawlers to an internal `/__og/` → `/api/v1/og/…`; also `sw.js` / `workbox-*.js` served `no-cache` (runbook §nginx). Not tried on a real nginx
- [x] `web-app/index.html`: default OG / Twitter tags — 2026-12-03: picture is `%VITE_PUBLIC_URL%/icon-512.png` (new `VITE_PUBLIC_URL`, the player app's own https address)
- [x] A small `usePageTitle(title)` hook used on every route (`"<Page> · DGSports"`) — 2026-12-03: `hooks/usePageTitle.js`; every page in `routes/index.jsx` (redirect-only routes land on a titled page); the venue, tournament, session and club names where the page has them ("Book · Smash Point BGC · DGSports")
- [x] Service worker via `vite-plugin-pwa` (Workbox): precache the shell, offline fallback page with Try again, "New version — reload" prompt (no silent reload); never cache `/api/*` — 2026-12-03: `vite-plugin-pwa` 2.0.0 (peer `vite ^8`), generateSW; precaches JS/CSS, icons, Latin fonts, `offline.html` (90 entries, ~1.25 MB); page loads are network-only (index.html not precached) with `public/offline.html` when there's no connection; `/api/*` and `/public/uploads/*` never touched; `components/PwaUpdatePrompt.jsx` (registered from the bundle — CSP-clean) shows "New version — Reload", checks hourly; off in `npm run dev`
- [x] `site.webmanifest`: `id`, `scope` (theme colour is in BUG-050) — already done by BUG-050 (`id: "/"`, `scope: "/"`); confirmed, no change
- [x] Profile (`pages/Public/Profile/hooks.jsx:36, 118`): resize to ~1024 px JPEG/WebP in a canvas before the size check and upload — 2026-12-03: `utils/imageResize.js` (WebP, JPEG where the browser can't write WebP; EXIF rotation kept); CR-052's type check, 5 MB check, messages and upload unchanged
- [x] `VenueCard.jsx:71`: `width`/`height`, `loading="lazy"`, `decoding="async"` — 2026-12-03: also the Play tab's venue tiles
- [x] Play (`MyGames/hooks.jsx:51-119`): load the secondary lists (recent venues, follows, hosted, hostable, past spots) only when their section is opened or scrolled into view, or combine them into one API reply — 2026-12-03: Book again / Following and Open Play history load when scrolled within 100 px of view (`hooks/useInViewOnce.js`); hosted / hostable only when the player has a booking still to come (hosting needs one). First load 9 → 4 Play-tab requests (plus the bell's, unchanged) for a player with nothing to come and the history below the fold. 2026-12-03 in a 360×740 browser with 2 bookings to come: 8 (hosted / hostable on, and Book again and history start in view on a short screen) — as designed

## Acceptance

- [ ] Messenger / Facebook Sharing Debugger shows the venue / event for all three link types — 2026-12-03: `curl -A facebookexternalhit/1.1` on the dev API gives the venue's tags, and the generic ones (200) for an unknown link; the Sharing Debugger needs the deployed nginx
- [x] Tab titles per page — browser 2026-12-03: "Discover · DGSports", "Book · <venue> · DGSports", "Play · DGSports"
- [x] Offline installed app → offline page with Try again — production build, service worker controlling the page, connection off → "You're offline" with Try again; back online, Try again reopens Discover
- [x] 12 MB photo sets as a profile picture — browser 2026-12-03: a 12.5 MB 4000×3000 JPEG through the Profile picture input → a 94 KB upload, 200 "Picture saved", the new 512×512 picture shows after a reload
- [ ] Discover doesn't shift as logos load — `VenueCard` logos have width/height 64, lazy, async; Discover's layout shift measured 0 (2026-12-03), but the dev venue has no logo, so a loading logo hasn't been seen — try with a venue that has one

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes — 2026-12-03: 767/767, lint 12 older warnings
- [x] `cd web-app && npm run lint && npm run build` passes — 2026-12-03: clean; `dist/` has `sw.js`, `workbox-*.js`, `offline.html`, `site.webmanifest`
- [x] Changelog entry added (`ref: CR-058`) — `docs/changelog/unpublished/2026-12-03-player-app-sharing-offline.md`
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
