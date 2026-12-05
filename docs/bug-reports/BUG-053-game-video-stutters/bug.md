# BUG-053 · Saved game video flickers / stutters (camera timestamps step every second)

> **Status:** Fixing — fix in the recorder, waiting for a game on Court 4 to confirm · **Severity:** High · **Reported:** 2026-12-05 · **Reported by:** bryanken00
> **Fix checklist:** [fix.md](fix.md)

## Summary

A whole-game video saved to Google Drive plays with a flicker / stutter about once a second, while
the same camera looks smooth in the Tapo app. The frames are all there; their timestamps are wrong.

## Where

- **Page / screen / endpoint:** the game page (`/session/:shareToken`) → the whole-game video on
  Google Drive. The live view and saved stretches read the same recording, so they are likely
  affected too.
- **Account / role:** any player
- **Environment:** standalone install at 192.168.18.10 (Windows installer, ffmpeg 9.1)
- **Recorder box (edge only):** Court 4 · camera 1920×1080 H.264, ~30 fps, keyframe every 60
  frames · G.711 audio (Tapo)

## Steps to reproduce

1. Start a game on Court 4, play ~1–2 minutes, end it.
2. Open the whole-game video from the game page (Drive).

## Expected

Smooth 30 fps playback, like the Tapo app.

## Actual

Video flickers / stutters about once a second. Evidence from the file
(`drive.google.com/file/d/17uvv9MIU5yqjFq_WXEpbXDy6wiJVVsJI`, 104.9 s, session
`kMnvCcwM6VDcF1eKDhKEew`, analysed with `ffprobe -show_entries packet=pts_time`):

- 3,103 video frames; **1,110 frame-to-frame steps of 0 ms** and 105 steps over 100 ms.
- The pattern repeats ~once a second (97 times in 105 s): **10–13 frames share one timestamp**,
  then ~4 frames later the clock **jumps ~415 ms** ahead. A player shows the burst at once and then
  holds a frame for 0.4 s — the "flicker".
- Not at the 2-second segment joins (only 273 of 1,110 zero steps are within 15 frames after a
  keyframe; 1 of 105 jumps lands on a keyframe), so the whole-game concat is not the cause: the
  recorded segments already carry these timestamps.
- The audio has the same fault (161 near-zero steps in 821 packets).
- Older game videos on the dev Mac (a different, 960×1280 camera) don't show it.

## Root cause

**Confirmed 2026-12-05** (raw capture below). ffmpeg's RTSP input re-times every packet from the camera's RTCP sender reports
whenever the session has **more than one stream** (video + audio): `rtpdec.c` `finalize_packet()`
maps RTP time to the RTCP NTP clock (`rtcp_ts_offset`), recomputed at each sender report. If this
camera's sender reports don't agree with its RTP timestamps (the Tapo's audio and video clocks drift
apart), each report — about once a second — steps the timestamps back ~0.4 s (the muxer then
clamps the following frames to the same time) and forward again. The recorder copies video
(`-c:v copy`, [recorder.js](../../../edge/src/recorder.js) `buildRecordArgs`), so the stepped
timestamps go straight into the buffer, the live view, saved stretches and the whole-game file.

**More from the file (2026-12-05):** the steps come every ~15 frames (~0.5 s), alternating back
~0.40 s and forward ~0.38 s; over the file they cancel (38.0 s back, 38.3 s forward), so they are
clock corrections, not lost frames. The camera's frame clock also runs ~1.5% slower than its audio /
wall clock (3,103 frames would be 103.4 s at 30 fps; the file spans 104.8 s), so the sender reports
are what keep picture and sound together — a fix can't just drop them.

**Decision (2026-12-05, bryanken00):** keep the sound; repair the timing on the box. The repair
(video evenly spaced at the real long-term rate, sound timed by its sample count) can't be tuned on
this file: the box's muxer already clamped every backward step into identical timestamps, so the
real step sizes are lost, and simulations on it leave the sound up to 1–1.5 s out of sync. It needs
the camera's **raw** timestamps (`ffprobe -show_entries packet=…` straight from the RTSP stream, no
muxer), with and without the audio track.

**Raw capture (2026-12-05, Court 4, `ffprobe -show_entries packet=…` straight from RTSP, 60 s each):**

- **Video only** (`-allowed_media_types video`, one stream → no RTCP mapping): 1,763 frames, steps
  2,790–3,150 ticks (~29.4 fps), **no step backward, none over 0.1 s** — the camera's own clock is clean.
- **Video + sound** (as the recorder reads it): the same steps, plus **115 jumps in 60 s**, one every
  13–18 frames (~0.5 s): +0.39 s, −0.38 s, +0.42 s, −0.29 s … The sound jumps too (+0.41 s / −0.36 s
  about every 6 packets). Between jumps the steps are exactly the video-only ones.
- Correction to the note above: with the jumps taken out, the frames' own clock matches the sound's
  sample count within ~0.1 % (59.55 s vs 59.6 s) — the "1.5 % slower" came from the muxer-clamped
  file, not the camera.
- A synthetic stream with the same jumps, recorded with the box's own arguments, reproduces the field
  file exactly: 649 "Non-monotonic DTS" warnings, 708 frames 1 tick apart, 60 holds > 60 ms, and the
  sound "backward in time".

**What would confirm it (done above):** two 30-second recordings from this camera with the recorder's own
arguments, one as today and one with `-allowed_media_types video` (one stream → ffmpeg keeps the
camera's RTP timestamps, no RTCP mapping). If the first shows the 0 ms runs + 0.4 s jumps and the
second doesn't, the hypothesis holds. Needs the camera's RTSP URL and the box's recorder stopped for
a minute (a Tapo serves one RTSP client).

## Resolution

The recorder repairs the timestamps as it records ([recorder.js](../../../edge/src/recorder.js)
`steadyTimestampExpr`, `STEADY_VIDEO_BSF`, `STEADY_AUDIO_FILTER`; ffmpeg ≥ 5): each stream keeps the
camera's own frame-to-frame steps — a jump (≤ 0 or ≥ 0.25 s) is replaced by the previous step — plus
a slowly averaged offset (running mean, then 20 s, at most 3 % of a step per packet) to the reader's
clock, so picture and sound stay on its long-term time and together; a real stall (> 1.5 s) is
followed at once. Video: `-bsf:v setts` (still stream copy; PTS keeps its distance to the repaired DTS,
so B-frames are safe). Sound: `-af asetpts=…,aresample=async=1000` before the AAC encoder (gap-free).
A camera without jumps comes out as it went in. On the synthetic stream every frame step is now
32.8–34.3 ms (none piled, none held), with no warnings. Games recorded before the update keep their
flicker.
