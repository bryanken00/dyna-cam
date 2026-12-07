---
type: fixed
impact: patch
audience: user
ref: BUG-053
---

Game videos, saved stretches and the live view from Tapo cameras no longer flicker or stutter: the picture plays as smoothly as in the Tapo app, with the sound kept and in step. Videos recorded before the update are unchanged.

## Dev notes

- edge/: the recorder repairs the camera's timestamps as it records (`src/recorder.js` `steadyTimestampExpr`, `STEADY_VIDEO_BSF` = `-bsf:v setts`, `STEADY_AUDIO_FILTER` = `-af asetpts,aresample=async=1000`; ffmpeg ≥ 5, 4.x boxes keep the old way). Video is still stream-copied. Ported from `standalone` (`3acb6de`).
- edge/: every venue's recorder box needs this update (`git pull` + `pm2 restart dyna-cam-edge`); old boxes keep working against the API, they just keep flickering.
- edge/: `npm run smoke` camera 1 now has Tapo-style timestamp jumps, and the game video must come out with no piled-up or held frames.
