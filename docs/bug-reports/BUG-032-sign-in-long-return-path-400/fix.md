# BUG-032 · Signing in from a venue's booking page with 9+ hours picked shows a raw error — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] API: an over-long `return` falls back to the default (as `safeReturnPath` does) instead of a 400 on a browser navigation
- [x] Book pages: keep the picks in sessionStorage across the sign-in instead of the URL (or cap them)

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] Short return paths unchanged

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-032`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
