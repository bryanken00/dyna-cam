# BUG-036 · Player pages: minor issues found in QA round 2 — Fix checklist

> Bug: [bug.md](bug.md)

## Fix (one line per item in bug.md)

- [x] Booking page: "Already paid? It shows here within a minute." under "The payment didn't go through"; long court names push the time out of the order list at 360 px
- [x] `?checkout=failed` ignored on Open Play and tournament pages
- [x] Book page after Back from checkout shows stale availability
- [x] Game page keeps polling its link after it starts returning 404
- [x] The main app's player pages miss fixes made in the player app
- [x] Player-page links land on the main app's home when `PLAYER_APP_URL` is empty
- [x] Times use the phone's clock, not Manila

## Wrap-up

- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [x] Changelog entry added (`type: fixed`, `ref: BUG-036`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
