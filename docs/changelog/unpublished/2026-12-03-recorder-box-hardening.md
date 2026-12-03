---
type: improved
impact: minor
audience: user
ref: CR-053
---

Recorder boxes keep recording when their disk fills up: they notice within seconds and clear the
oldest spare footage first, never a game that is still being kept. Games and saved replays stay
on the right moment even when a box's clock drifts, and a box that is far off stops and says so
instead of saving the wrong moment. The Dashboard's box card now also shows the box's own
uptime, memory, restarts, video processes, buffer size, the last disk error and whether its disk
or clock needs attention.

## Dev notes

- `edge/`: **every recorder box needs this update** (old boxes keep working; their new Dashboard
  fields show "—").
- `edge/`: disk checked every 5 s; the critical level is now the larger of `DISK_CRITICAL_PERCENT`
  (new, default 5) of the disk and ~2 min of writing (never under 500 MB). `DISK_CRITICAL_MB` is
  now optional and, when set, fixes the level as before. Under critical: kept videos already on
  Drive go, then the oldest plain buffer by size; game footage and videos not on Drive go only
  under the emergency level (~2 min of writing, ≥ 500 MB).
- `edge/`: clock offset 2–30 s → game/clip windows corrected; > 30 s → the game or save fails
  with "The recorder box's clock is … — fix its time (NTP: chronyc tracking), then press Retry".
- `edge/`: API retries use full-jitter backoff and honour `Retry-After` (seconds or a date) on
  429/503. The segment index is appended to `index.log` and compacted into `index.json`; timing
  is O(n log n) (10,800 segments in a few ms).
- `back/`: the heartbeat's `system` takes `agentUptimeSeconds`, `rssMb`, `restarts`,
  `ffmpegProcesses`, `lastDiskError`, `lastDiskErrorAt`, `bufferMb`, `jobsMb`, `diskCriticalMb`,
  `diskCritical`, `writeKbps`, `clockStatus` — all optional, stored in `devices.lastStatus` (JSON),
  no migration. DISK_LOW also opens when the box reports `diskCritical`; CLOCK_OFF says whether
  the box corrects or refuses.
- `front/`: Dashboard box card shows the new fields.
