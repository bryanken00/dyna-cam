# CR-058 · Player app: better shared links, works on weak signal, lighter pages — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered

## Build

- [ ] API (or server) route that returns `index.html` with `og:title`, `og:description`, `og:image`, `twitter:card` for `/book/:token`, `/events/:key`, `/open-play/:token` (public fields only; unknown token → generic tags); tests for each and for an unknown token
- [ ] nginx: send those three paths to it only for link-preview bots (user-agent match); players get the normal app; runbook updated
- [ ] `web-app/index.html`: default OG / Twitter tags
- [ ] A small `usePageTitle(title)` hook used on every route (`"<Page> · DGSports"`)
- [ ] Service worker via `vite-plugin-pwa` (Workbox): precache the shell, offline fallback page with Try again, "New version — reload" prompt (no silent reload); never cache `/api/*`
- [ ] `site.webmanifest`: `id`, `scope` (theme colour is in BUG-050)
- [ ] Profile (`pages/Public/Profile/hooks.jsx:36, 118`): resize to ~1024 px JPEG/WebP in a canvas before the size check and upload
- [ ] `VenueCard.jsx:71`: `width`/`height`, `loading="lazy"`, `decoding="async"`
- [ ] Play (`MyGames/hooks.jsx:51-119`): load the secondary lists (recent venues, follows, hosted, hostable, past spots) only when their section is opened or scrolled into view, or combine them into one API reply

## Acceptance

- [ ] Messenger / Facebook Sharing Debugger shows the venue / event for all three link types
- [ ] Tab titles per page
- [ ] Offline installed app → offline page with Try again
- [ ] 12 MB photo sets as a profile picture
- [ ] Discover doesn't shift as logos load

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] Changelog entry added (`ref: CR-058`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
