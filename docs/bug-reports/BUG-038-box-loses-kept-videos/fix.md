# BUG-038 · Recorder box can lose its kept game videos — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced steps 2–4 in bug.md with unit tests (fake fs / injected errors)
- [ ] Step 1 reproduced with a truncated `videos.json`; the power-cut part stays a hypothesis unless tried on box hardware

## Fix

- [ ] `util.js` `writeJsonAtomic`: open the temp file, write, `fsync`, close, rename, then `fsync` the folder
- [ ] `util.js` `readJson`: log an error when a file is corrupt (the name it was moved to), and let callers know (e.g. an option that returns `{ value, corrupt: true }`)
- [ ] `videos.js` `load()`: when the list is missing or corrupt, **rebuild** entries from the folders that hold a video file (size, mtime) instead of deleting them; never delete a folder that has a video file in it unless the list says it was uploaded or expired
- [ ] `videos.js` `save()`: chain on `this.writing.catch(() => {})` so one failed write doesn't break later ones; the failing call still rejects
- [ ] `jobs.js` `makeGame`: move `videos.adopt()` (and the `queue.update` after it) inside error handling that sets a backoff `nextAttemptAt`
- [ ] `jobs.js` `dispatch`: on an unexpected step error, set `nextAttemptAt` with backoff on the entry so nothing re-runs every second
- [ ] `jobs.js` `driveFailed`: call `forget()` only for `ENOENT` or a short read (the file really is gone or wrong); any other error is retried with backoff and the copy is kept
- [ ] Tests: corrupt/empty `videos.json` keeps and re-lists the folders; a failed save doesn't break the next; `adopt` throwing backs off; `ENOSPC`/`EMFILE` during a Drive upload keeps the file

## Check nothing else broke

- [ ] Searched for other `.then` write chains and `rm(... recursive)` calls in `edge/src`; other hits fixed or logged
- [ ] The keep-time cleanup and `box-deleted` report still remove expired videos and tell the API
- [ ] A real game still goes record → whole-game file → Drive

## Wrap-up

- [ ] `cd edge && npm run lint && npm test` passes
- [ ] `cd edge && npm run smoke` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-038`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
