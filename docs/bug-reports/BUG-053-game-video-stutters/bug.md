# BUG-053 · Game videos from Tapo cameras flicker / stutter (camera timestamps jump every half second)

> **Status:** Fixing — fix in the recorder (ported from `standalone` `3acb6de`), waiting for a game on a Tapo court · **Severity:** High · **Reported:** 2026-12-05 · **Reported by:** bryanken00
> **Fix checklist:** [fix.md](fix.md)

## Summary

Whole-game videos, saved stretches and the live view from a Tapo camera flicker / stutter about
twice a second, while the same camera is smooth in the Tapo app and in VLC. Every frame is there;
the recorder stores them with wrong timestamps. Found on the standalone edition (CR-053); `main`'s
recorder box records with the same ffmpeg arguments, so every venue box with a Tapo camera (or any
camera that sends sound) is affected.

## Where

- **Page / screen / endpoint:** the game page (`/session/:shareToken`) → the whole-game video on
  Google Drive; the live view and saved stretches read the same recording.
- **Account / role:** any player
- **Environment:** reported on the standalone install at 192.168.18.10 (Windows, ffmpeg 9.1) and
  reproduced on a dev Mac (ffmpeg 9.x); `main`'s box uses the same arguments.
- **Recorder box (edge only):** Court 4 · Tapo, H.264 ~29.4 fps + G.711 A-law 8 kHz sound

## Steps to reproduce

1. Record a game on a court with a Tapo camera (sound on — `RECORD_AUDIO` default).
2. Open the whole-game video, or watch the live view.

## Expected

Smooth ~30 fps playback with sound, like the Tapo app / VLC.

## Actual

About every half second a dozen frames are shown at once, then one frame is held for ~0.4 s. In
the reported file (104.9 s): 1,110 of 3,103 frame steps are 0 ms and 105 are over 100 ms; the sound
has the same fault. The recorder's ffmpeg logs `Non-monotonic DTS … changing to …` for the video and
`Queue input is backward in time` for the audio.

## Root cause

**Confirmed 2026-12-05.** With **more than one stream** (video + sound), ffmpeg's RTSP reader
(`libavformat/rtpdec.c` `finalize_packet()`) re-times every packet from the camera's RTCP sender
reports. A Tapo's reports disagree with its frames by ~0.4 s, so each report moves the clock
±0.4 s. The recorder ([recorder.js](../../../edge/src/recorder.js) `buildRecordArgs`:
`-map 0:v:0 -map 0:a? -c:a aac … -c:v copy`) stream-copies those timestamps into the buffer; the
segment muxer turns every backward jump into a run of frames 1 tick apart, then a hold. The live
view, clips/saves and whole-game copies all read that buffer.

Raw capture from the camera (`ffprobe -show_entries packet=…` straight from RTSP, 60 s each):

- **Video only** (`-allowed_media_types video` → one stream, no RTCP mapping): 1,763 frames, steps
  2,790–3,150 ticks of 90 kHz, none backward, none over 0.1 s — the camera's own clock is clean.
- **Video + sound** (as the recorder reads it): the same steps plus **115 jumps in 60 s**, one every
  13–18 frames: +0.39 s, −0.38 s, +0.42 s, −0.29 s … The sound jumps too (+0.41 / −0.36 s about
  every 6 packets).
- With the jumps taken out, the frames' clock matches the sound's sample count within ~0.1 %, so
  dropping the sound is not needed (and was ruled out: the venue wants sound).
- A synthetic stream with the same jumps recorded with the box's own arguments reproduces the field
  file exactly (649 `Non-monotonic DTS`, 708 frames 1 tick apart, 60 holds > 60 ms).

## Resolution

On `standalone` (commit `3acb6de`): the recorder repairs the timestamps as it records —
`edge/src/recorder.js` `steadyTimestampExpr`, `STEADY_VIDEO_BSF`, `STEADY_AUDIO_FILTER`, used by
`buildRecordArgs` when ffmpeg ≥ 5. Each stream keeps the camera's own frame-to-frame steps (a jump
≤ 0 or ≥ 0.25 s is replaced by the previous step) plus a slowly averaged offset to the reader's
clock (running mean, then 20 s, at most 3 % of a step per packet), so picture and sound keep their
long-term time and stay together; a real stall (> 1.5 s) is followed at once.

- Video: `-bsf:v setts=dts='…':pts='…'` — still stream copy; PTS keeps its distance to the repaired
  DTS, so B-frames keep their order.
- Sound: `-af asetpts='…',aresample=async=1000` before the AAC encoder (gap-free for the encoder).
- A camera without jumps comes out unchanged; ffmpeg 4.x boxes keep the old arguments.

Result on the real camera: 0 piled-up frames in 75 s (was about a third); the only longer steps are
frames the camera itself skips (same count as the video-only capture). Synthetic: every step
32.8–34.3 ms, no warnings. Games recorded before the update keep their flicker.

Ported to `main` on 2026-12-07 (same `edge/` code; lint, 379 tests and the smoke test pass, and the
smoke test fails with the old recorder).
