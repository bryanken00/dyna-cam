# BUG-053 · Game videos from Tapo cameras flicker / stutter — Fix checklist

> Bug: [bug.md](bug.md)

The fix exists on `standalone` (commit `3acb6de`, `edge/` only). Ported to `main` file by file
(2026-12-07): the four `edge/` files applied cleanly; only the docs differ between the branches.

## Confirm

- [x] Reproduced: field video (standalone) + synthetic stream with the camera's jumps
- [x] Root cause confirmed with a raw RTSP capture (video only: clean; video + sound: ±0.4 s jumps every ~0.5 s)
- [x] Confirmed on `main`'s recorder: same `buildRecordArgs` audio + video arguments (`-map 0:a? -c:a aac … -c:v copy`, no timestamp repair)

## Fix (port from `standalone` `3acb6de`)

- [x] `edge/src/recorder.js`: add `steadyTimestampExpr(ts, { missing, averageSeconds = 20, jumpSeconds = 0.25, resyncSeconds = 1.5, slew = 0.03 })`, `STEADY_VIDEO_BSF` and `STEADY_AUDIO_FILTER`
- [x] `buildRecordArgs`: when `ffmpegMajor >= 5`, `-af STEADY_AUDIO_FILTER` between `-map 0:a?` and `-c:a aac` (only with audio), and `-bsf:v STEADY_VIDEO_BSF` after `-c:v copy`
- [x] `edge/test/recorder.test.js`: the arguments (order, ffmpeg 4 and no-audio cases) and the expression (quotes, brackets, registers 0–6, options)
- [x] `edge/scripts/smoke.js`: `TAPO_JUMPS` input bitstream filters on camera 1 (`pipedSpawn(file, { jumps })`), and `frameSteps()` + a check in `checkGameFile` — no frame steps under 1/3 or over 3 frame times
- [x] `edge/README.md` (Tapo section): item on steady timestamps

## Check nothing else broke

- [x] Clip cutting (60 s stacked clips), live view and restreams on `main` still pass the smoke test (clip 65.00 s, restreams live)
- [x] Segment timing (`segments.js`) and game windows still line up with the wall clock (smoke: 60 s game windows, live clock never goes back)
- [x] Two-camera courts and cameras without audio unaffected; B-frames keep their order (smoke camera 2: 40.0 ms steps; synthetic B-frame stream decodes clean)

## Wrap-up

- [x] `cd edge && npm run lint && npm test` passes (379)
- [x] `cd edge && npm run smoke` passes (camera 1 game video 32.2–34.8 ms steps), and fails with the old `recorder.js` (live clock jumps back)
- [ ] A new game on a Tapo court plays smoothly with sound (live view and whole-game video) — the same code on `standalone` already records Court 4 smoothly (0 piled frames in 75 s); a game on a `main` venue box still to check
- [x] Changelog entry added (`type: fixed`, `ref: BUG-053`) — note that every venue's box needs the update
- [ ] `bug.md` status set to `Fixed`, Resolution updated for `main`
