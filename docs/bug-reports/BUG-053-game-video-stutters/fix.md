# BUG-053 · Saved game video flickers / stutters — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced in the saved game video (timestamp analysis in bug.md)
- [x] Raw timestamps from the Court 4 camera (ffprobe, 60 s, with audio / video only) to tune the repair
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] Keep sound (decided): the recorder repairs timestamps as it records (`edge/src/recorder.js` `buildRecordArgs`) — video `-bsf:v setts=…`, sound `-af asetpts=…,aresample=async=1000`: the camera's own steps with jumps replaced, plus a slowly averaged offset to the reader's clock (simulated on the raw capture: picture and sound within ~0.1 s)
- [x] Unit test for the arguments; a smoke-test camera with stepped timestamps (camera 1: +0.39 s every other 15 frames, +0.30 s every other 6 audio packets) whose game video must have no piled-up or held frames
- [x] `edge/README.md` (Tapo section) explains it

## Check nothing else broke

- [ ] Live view, "Save the last…" and whole-game files from the same camera play smoothly (the Court 4 buffer on the dev Mac already is: 0 piled frames in 75 s, long steps only where the camera itself skips a frame — a game on the page still to check)
- [x] Segment timing (`segments.js`) and clip windows still line up with the wall clock (smoke: 65.00 s clip, 60 s game windows, live clock never goes back)
- [x] Two-camera courts and cameras without audio unaffected (smoke camera 2: 40.0 ms steps, stacked clip; synthetic: B-frames keep their order)

## Wrap-up

- [x] `cd edge && npm run lint && npm test` passes (317)
- [x] `cd edge && npm run smoke` passes (camera 1 game video frame steps 32.2–34.8 ms; the old recorder fails it)
- [ ] The steps in bug.md no longer reproduce (a new game on Court 4 plays smoothly)
- [x] Changelog entry added (`type: fixed`, `ref: BUG-053`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
