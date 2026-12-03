# BUG-039 · A live link can download a court's older footage — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced with a test in `test/live.test.js`: a live-signed request for an old segment returned 200 on the old code
- [x] Root cause confirmed in bug.md

## Fix

- [x] `live.js` `segmentInLiveWindow`: a live (non-replay) segment is served only if the live playlist lists it now, or it is ≤ 30 s older than the oldest one listed; otherwise 404 "No such segment". Names are compared with each other, never with the clock, because on Windows they lag it (BUG-004) — so this is the playlist window, not "now − LIVE_DVR_SECONDS"
- [x] Tests: a live segment inside the window → 200; one a reload behind → 200; older footage → 404; the open segment → 404; a replay link still gets its own older stretch

## Check nothing else broke

- [ ] The session device and the game page's live view still play and seek within the DVR span — to try on a real box (the smoke run's restreams read the live view and went live)
- [x] Replay links (CR-029) still serve their own stretch (existing and new tests)
- [x] Camera 2 (`cam2/`) follows the same rule (same `serveSegment`; existing cam2 test passes)

## Wrap-up

- [x] `cd edge && npm run lint && npm test` passes
- [x] The steps in bug.md no longer reproduce
- [x] Changelog: unreleased, so a Dev-notes line in `2026-11-19-live-rewind.md` (CR-014)
- [x] `bug.md` status set to `Fixed`, Resolution filled
