# BUG-048 · Player app: actions misbehave on slow networks — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced items 1–4 with DevTools "Slow 3G" / offline — confirmed from the code; the fixed behaviour run throttled 2026-12-03 (below)
- [x] Root cause confirmed in bug.md

## Fix (one line per item in bug.md)

- [x] Open Play Join / Pay, tournament Register / Pay and Booking check-in keep an `isRedirecting` flag set before `location.assign`, reset on `pageshow` (persisted), as Book does; buttons use it — `hooks/useLeavingPage.js`
- [x] `axiosInstance` and `playerAxios` get a default `timeout` (~25 s); a timeout shows the existing "Couldn't reach DGSports" message — 25 s; photo upload 2 min
- [x] `ErrorBoundary`: "Try again" reloads the current URL; a chunk-load error (`Failed to fetch dynamically imported module` / `ChunkLoadError`) reloads once by itself; a per-route boundary around `Suspense`
- [x] Book: while `availabilityFetching` with placeholder data, dim the grid, show "Updating…", and disable chips — keyed on `isPlaceholderData`, so the minute refresh doesn't dim it

## Check nothing else broke

- [x] Searched for other `window.location.assign(` in `onSuccess` handlers (web-app and front public pages) — the rest are staff or sign-in links (Google Drive connect, the sign-in button) and the dev-only payment sandbox
- [x] Book and Booking pay flows still work after Back from Xendit — unchanged code (their own `isRedirecting`)

## Wrap-up

- [x] `cd web-app && npm run lint && npm run build` passes
- [x] The steps in bug.md no longer reproduce on a throttled phone — 2026-12-03, a 360×740 browser on Slow 3G (2 s latency, 400 kbps), not a real phone:
  - **Busy until the page leaves:** Open Play Join and Pay now stay busy until the page leaves (about 4.1 s). Three extra taps sent no extra request, and the button is usable again after Back.
  - **Request timeout:** a request held open gives up at 25.2 s with "Couldn't reach DGSports — check your connection."
  - **Failed page download:** a blocked page download shows "Couldn't load this page" on the same URL, and Try again opens the booking.
  - **Book page date change:** "Updating…" shows, and the grid is dimmed and untappable until the new day's hours arrive (2.1 s).
- [x] Changelog entry added (`type: fixed`, `ref: BUG-048`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
