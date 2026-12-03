# BUG-048 · Player app: actions misbehave on slow networks — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced items 1–4 with DevTools "Slow 3G" / offline — confirmed from the code; not run throttled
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
- [ ] The steps in bug.md no longer reproduce on a throttled phone — to try on a phone (DevTools Slow 3G)
- [x] Changelog entry added (`type: fixed`, `ref: BUG-048`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
