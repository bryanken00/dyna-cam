# BUG-033 · A crafted Profile link crashes the page (weak `next` check) — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Move SignedIn's `safeNext` (allow-list) to a shared util in each app and use it in Profile too

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] grep other `next=` / `returnPath` readers

## Wrap-up

- [ ] `cd front && npm run lint && npm run build` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-033`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
