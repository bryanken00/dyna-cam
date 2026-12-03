# BUG-048 · Player app: actions misbehave on slow networks — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced items 1–4 with DevTools "Slow 3G" / offline
- [ ] Root cause confirmed in bug.md

## Fix (one line per item in bug.md)

- [ ] Open Play Join / Pay, tournament Register / Pay and Booking check-in keep an `isRedirecting` flag set before `location.assign`, reset on `pageshow` (persisted), as Book does; buttons use it
- [ ] `axiosInstance` and `playerAxios` get a default `timeout` (~25 s); a timeout shows the existing "Couldn't reach DGSports" message
- [ ] `ErrorBoundary`: "Try again" reloads the current URL; a chunk-load error (`Failed to fetch dynamically imported module` / `ChunkLoadError`) reloads once by itself; a per-route boundary around `Suspense`
- [ ] Book: while `availabilityFetching` with placeholder data, dim the grid, show "Updating…", and disable chips

## Check nothing else broke

- [ ] Searched for other `window.location.assign(` in `onSuccess` handlers (web-app and front public pages)
- [ ] Book and Booking pay flows still work after Back from Xendit

## Wrap-up

- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce on a throttled phone
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-048`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
