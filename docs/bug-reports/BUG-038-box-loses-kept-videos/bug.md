# BUG-038 · Recorder box can lose its kept game videos

> **Status:** Fixed · **Severity:** Critical · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI)
> **Fix checklist:** [fix.md](fix.md)
> **Source:** [system review 2026-12-03](../../system-review-2026-12-03.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md)

## Summary

The box keeps each game's whole video (CR-040) until it reaches the court's Google Drive. If the
court has no Drive connected yet, or the upload is still pending, that kept copy is the **only**
copy. Several paths can delete it or wedge the box:

1. A power cut during a write can leave `videos.json` corrupt. At the next start the box treats it
   as empty and **deletes every kept-video folder**.
2. One failed `videos.json` write (e.g. a moment of disk full) makes every later save fail until
   the process restarts.
3. A failure while adopting a finished game video re-runs the whole-game copy (GBs) about once a
   second, with no backoff.
4. Any non-API error during a Drive upload (disk full, too many open files) is treated as "the
   file is bad", and the kept copy is deleted.

## Where

- **Page / screen / endpoint:** recorder box: kept game videos (`DATA_DIR/videos/`), game job lane
- **Account / role:** —
- **Environment:** every venue
- **Recorder box (edge only):** all boxes since CR-040

## Steps to reproduce

1. **Corrupt list:** with kept videos on the box, stop the agent, truncate `videos/videos.json` to
   0 bytes (what a power cut mid-rename can leave), start the agent → the kept folders are gone.
2. **Broken save chain:** make one `writeJsonAtomic` call in `VideoStore.save()` reject (e.g. a
   read-only `videos/` folder for a moment) → every later `save()` rejects at once, even after the
   folder is writable again.
3. **Copy loop:** make `videos.adopt()` throw after a game has been made → the job stays in phase
   `copying` with `nextAttemptAt: 0`, and `makeGame` runs again on the next dispatch.
4. **Forgotten copy:** make the Drive upload step throw a plain `Error` with `code: "ENOSPC"` → the
   kept video's folder is deleted and the game goes back to `waiting`.

## Expected

A kept video is deleted only when its upload is confirmed or its keep time is up. A bad write or
a disk error is retried with backoff, and a corrupt list is rebuilt from what is on disk.

## Actual

As in the summary: the videos are deleted, the store stays broken, or the copy runs in a loop.

## Root cause

- **No fsync:** [util.js:97-102](../../../edge/src/util.js#L97-L102) `writeJsonAtomic` writes a temp file
  and renames it, but never fsyncs the file or the folder. After a power cut the rename can survive
  while the data doesn't (file-system dependent, so this part is *hypothesis*: it needs a real power
  pull on the box's file system to confirm).
- **Corrupt → empty:** [util.js:105-118](../../../edge/src/util.js#L105-L118) `readJson` moves a corrupt
  file aside and returns the fallback (`{ videos: {} }`) without telling the caller.
- **Empty list → delete:** [videos.js:64-80](../../../edge/src/videos.js#L64-L80) `VideoStore.load`
  removes every folder in `videos/` that the list doesn't name, which is all of them when the list
  came back empty.
- **Save chain never recovers:** [videos.js:84-88](../../../edge/src/videos.js#L84-L88)
  `this.writing = this.writing.then(...)` has no `.catch`, so one rejected write leaves `writing`
  rejected and every later `.then` is skipped. `queue.js` already guards its chain; this one doesn't.
- **Copy loop:** [jobs.js:555](../../../edge/src/jobs.js#L555) calls `this.videos.adopt()` after the
  `try` in `makeGame` (the try ends at [jobs.js:533](../../../edge/src/jobs.js#L533)), so a throw goes up
  to `dispatch`, whose catch at [jobs.js:285](../../../edge/src/jobs.js#L285) only logs it. The entry
  keeps its phase and `nextAttemptAt`, so it's picked again on the next pass.
- **Wrong error → delete:** [jobs.js:688-707](../../../edge/src/jobs.js#L688-L707) `driveFailed` treats
  every error that isn't an `ApiError` as an unusable file and calls
  [videos.js:133-138](../../../edge/src/videos.js#L133-L138) `forget()`, which deletes the folder without
  telling the API.

## Resolution

`writeJsonAtomic` now fsyncs the temp file and its folder. At start-up a kept-video folder the list doesn't name is listed again from its new `meta.json` (or folder name) instead of deleted, and the next fresh `/config` decides. `VideoStore.save()` chains past a failed write. Unhandled job-step errors back off (5 s → 5 min); a file already in the store is never copied again; and a Drive upload error forgets the kept copy only when the file itself is gone or short (`ENOENT` / `SHORT_READ`). The power-cut corruption itself stays a hypothesis until tried on box hardware; the code no longer deletes anything because of it.
