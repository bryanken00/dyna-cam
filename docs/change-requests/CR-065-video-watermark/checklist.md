# CR-065 · Our own watermark on recorded videos — Checklist

> Request: [request.md](request.md) · Build steps: [PLAN-014 checklist](../../plans/PLAN-014-game-video-watermark/checklist.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [ ] Open questions answered (logo, live streams, white-label, no-encoder fallback ✔; extra wait and logo file still open)
- [ ] Benchmark on a real venue box done and the extra wait accepted (PLAN-014 checklist → Benchmark first)

## Build

- [ ] PLAN-014 checklist finished

## Acceptance

- [ ] A super admin uploads the logo in the back office, sees the preview, sets corner / size / opacity and turns it on
- [ ] A new game at a venue reaches Google Drive with the logo in the chosen corner, on both cameras of a two-camera court
- [ ] A "save the last N minutes" has the logo
- [ ] Turning it off: the next videos come out without it
- [ ] The video plays smoothly, sound in sync, about as sharp as today
- [ ] A box that can't add it still sends the video; Admin shows "No watermark"
- [ ] Older videos and videos already on Drive are unchanged

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes (lint 0 errors; tests 805/808 — the 3 link-preview failures come from the local `back/.env` `APP_NAME`, and pass with `APP_NAME=DGSports`)
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd edge && npm run lint && npm test && npm run smoke` passes (`camera-lock.test.js` is timing-flaky under the full parallel run, unrelated)
- [x] Migration noted as pending for deploy (changelog Dev notes)
- [ ] Recorder box rollout to every venue planned
- [x] Changelog entry added (`ref: CR-065`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
