# BUG-033 · A crafted Profile link crashes the page (weak `next` check) — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] Move SignedIn's `safeNext` (allow-list) to a shared util in each app and use it in Profile too

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] grep other `next=` / `returnPath` readers

## Wrap-up

- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-033`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
