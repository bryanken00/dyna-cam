# BUG-053 · Saved game video flickers / stutters — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced in the saved game video (timestamp analysis in bug.md)
- [ ] Raw timestamps from the Court 4 camera (ffprobe, 60 s, with audio / video only) to tune the repair
- [ ] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Keep sound (decided): the recorder repairs timestamps as it records (`edge/src/recorder.js` `buildRecordArgs`) — video `-bsf:v setts=…` evenly spaced at the real long-term rate with the camera's clock as a bounded guide; sound `-af asetpts=…` from its sample count — tuned on the raw capture so picture and sound stay within ~0.1 s
- [ ] Unit test for the arguments; a smoke-test camera with stepped timestamps (back/forward ~0.4 s every 0.5 s) that must come out smooth and in sync
- [ ] `edge/README.md` (Tapo section) explains it

## Check nothing else broke

- [ ] Live view, "Save the last…" and whole-game files from the same camera play smoothly
- [ ] Segment timing (`segments.js`) and clip windows still line up with the wall clock
- [ ] Two-camera courts and cameras without audio unaffected

## Wrap-up

- [ ] `cd edge && npm run lint && npm test` passes
- [ ] `cd edge && npm run smoke` passes
- [ ] The steps in bug.md no longer reproduce (a new game on Court 4 plays smoothly)
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-053`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
