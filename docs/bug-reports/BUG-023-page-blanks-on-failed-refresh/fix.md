# BUG-023 · The game page goes blank when one background refresh fails — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] Show the error state only when there's no data (`loadError && !session`); otherwise keep the page and show a small "reconnecting" note
- [x] Apply to Session, Booking and Clip (front) and the player app's Booking page

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] A truly bad link still shows the error

## Reopened 2026-11-30 (QA round 2)

- [x] Both Booking pages: a 404/400 shows the not-found state even when a booking was loaded; `reconnecting` only for other errors
- [x] Clear `reconnecting` on the next successful fetch for unpolled statuses too (or refetch once after an error)
- [x] Lint / tests / build pass again; `bug.md` back to `Fixed` with the Resolution updated

## Wrap-up

- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [x] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-023`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
