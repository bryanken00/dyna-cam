# BUG-039 · A live link can download a court's older footage — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with a test in `test/live.test.js`: a live-signed request for an old segment returns 200
- [ ] Root cause confirmed in bug.md

## Fix

- [ ] `live.js`: for a live (non-replay) segment request, serve it only if its epoch is within the live window: from `now − liveDvrSeconds − a small margin` to now (the same window `servePlaylist` lists); otherwise 404 "No such segment"
- [ ] Tests: a live segment inside the window → 200; older than the window → 404; replay links unchanged

## Check nothing else broke

- [ ] The session device and the game page's live view still play and seek within the DVR span
- [ ] Replay links (CR-029) still serve their own stretch
- [ ] Camera 2 (`cam2/`) follows the same rule

## Wrap-up

- [ ] `cd edge && npm run lint && npm test` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: security`, `ref: BUG-039`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
