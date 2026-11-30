# BUG-023 · The game page goes blank when one background refresh fails — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Show the error state only when there's no data (`loadError && !session`); otherwise keep the page and show a small "reconnecting" note
- [ ] Apply to Session, Booking and Clip (front) and the player app's Booking page

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] A truly bad link still shows the error

## Wrap-up

- [ ] `cd front && npm run lint && npm run build` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-023`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
