# BUG-038 · Recorder box can lose its kept game videos — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced steps 2–4 in bug.md with unit tests (fake fs / injected errors) — 8 of the 9 new tests in `test/drive.test.js` fail on the old code
- [x] Step 1 reproduced with a truncated / empty `videos.json` (old code deleted the folders); the power-cut part stays a hypothesis unless tried on box hardware

## Fix

- [x] `util.js` `writeJsonAtomic`: open the temp file, write, `fsync`, close, rename, then `fsync` the folder (skipped where a folder can't be opened — Windows)
- [x] `util.js` `readJson`: a corrupt file is moved aside and `onCorrupt(movedTo)` lets the caller log it and rebuild
- [x] `videos.js` `load()`: a folder the list doesn't name is **listed again** from its `meta.json` (written by `adopt`) or its folder name when it holds `game.mp4`; removed only when it holds none; a hashed folder that can't be matched is left on disk and logged
- [x] `videos.js` `save()`: chains on `this.writing.catch(() => {})`; the failing call still rejects
- [x] `jobs.js` `makeGame`: `adoptGame()` carries on with the stored file when only the list save failed; a job at `waiting` whose file is already in the store goes straight to `uploading` (no second copy)
- [x] `jobs.js` `dispatch`: an unhandled step error → `stepFailed()` sets `nextAttemptAt` with backoff 5 s → 5 min (in memory first, then the queue)
- [x] `jobs.js` `driveFailed`: `forget()` only for `ENOENT` or `SHORT_READ` (`drive.js` tags a short read); any other error keeps the copy and retries with backoff, then `/fail` with the copy kept
- [x] Tests: corrupt/empty `videos.json` keeps and re-lists the folders; an older box's folder without `meta.json`; re-listed videos follow the next `/config`; a failed save doesn't break the next; a step error backs off; the list-save failure after adopt carries on; `ENOSPC`/`EMFILE` during a Drive upload keeps the file; a short file is made again

## Check nothing else broke

- [x] Searched for other `.then` write chains (only `queue.js`, already safe) and `rm(... recursive)` calls in `edge/src`: job work folders (`jobs.js` recover) can be made again from the buffer; camera folders are removed only with no segments left — no other hit can lose the only copy
- [x] The keep-time cleanup and `box-deleted` report still remove expired videos and tell the API (existing VideoStore tests pass)
- [x] A real game still goes record → whole-game file → Drive (`npm run smoke`: game copy + Drive stand-in with a dropped connection)

## Wrap-up

- [x] `cd edge && npm run lint && npm test` passes (327 tests)
- [x] `cd edge && npm run smoke` passes
- [x] The steps in bug.md no longer reproduce (steps 2–4 by test; step 1's power cut still to try on box hardware)
- [x] Changelog: unreleased, so a Dev-notes line in `2026-11-18-whole-game-video.md` (CR-003); CR-040 (still open, no entry yet) has a note in its checklist to mention it
- [x] `bug.md` status set to `Fixed`, Resolution filled
