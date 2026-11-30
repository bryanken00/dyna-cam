# BUG-032 · Signing in from a venue's booking page with 9+ hours picked shows a raw error — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] API: an over-long `return` falls back to the default (as `safeReturnPath` does) instead of a 400 on a browser navigation
- [ ] Book pages: keep the picks in sessionStorage across the sign-in instead of the URL (or cap them)

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] Short return paths unchanged

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-032`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
