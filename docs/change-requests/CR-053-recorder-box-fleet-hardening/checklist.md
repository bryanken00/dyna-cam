# CR-053 · Recorder box: keep up under load and report more — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered

## Build

### Disk
- [x] `recorder.js` `startTicker`: check disk every 5 s (was 60 s, [recorder.js:655](../../../edge/src/recorder.js#L655)); `statfs` is cheap — its own timer (`DISK_CHECK_MS`), so a slow tick never delays it
- [x] `config.js`: critical level from the chosen rule (percentage and/or write rate) instead of a fixed `DISK_CRITICAL_MB` 500 ([config.js:228](../../../edge/src/config.js#L228)); keep the env override — `health.js` `diskLevels`: the larger of `DISK_CRITICAL_PERCENT` (5) and ~2 min of writing at the measured rate, never under 500 MB; an emergency level (the 2 min, ≥ 500 MB) keeps the old "stop keeping game footage" step; `DISK_CRITICAL_MB` fixes both
- [x] Under critical: prune the oldest plain-buffer segments by size until above the level (respecting the answer on keep windows), log what was removed — `segmentsToFree`: oldest across folders, never inside a kept game window, never the newest ~90 s or a folder's open file; logged at most once a minute while critical
- [x] Count `jobs/` and kept videos in the disk report — heartbeat `bufferMb`, `jobsMb` (+ `localVideoMb`); the "disk critical" log line names all three
- [x] `videos.js`: run the kept-video cleanup when disk goes critical, not only every 5 min ([videos.js:28](../../../edge/src/videos.js#L28)) — `freeDiskNow` from the 5-second check; videos not on Drive only under the emergency level

### Segment timing
- [x] `segments.js` `anchors()` ([segments.js:127-145](../../../edge/src/segments.js#L127-L145)): sort each run by start time and use a sliding window (O(n log n)) — sliding-window minimum (deque); checked against the pairwise rule in a test
- [x] `segments.js` `loadTimeline`: append new rows to the index instead of rewriting the whole file each tick ([segments.js:204](../../../edge/src/segments.js#L204)); compact occasionally — `index.log` (JSON lines), folded into `index.json` at 600 lines or stale rows; `readSegmentIndex` used by `live.js` too. Also: the tick passes its entries to `loadTimeline` and keeps a stat cache of closed segments
- [x] Benchmark test: 10,800 segments stay under a few ms — `buildTimeline` ≈ 5–6 ms on a laptop (test bound 50 ms)

### Retries and clock
- [x] `util.js` `backoffMs`: full jitter (`random(0, capped)`), used by polls, uploads and enrolment — `expBackoffMs` (no jitter) kept for camera and restream restarts and local step errors
- [x] Honour an API `Retry-After` header on 429/503 — seconds or an HTTP date; job poll/uploads (as before), first `/config`, and enrolment on 503
- [x] `sync.js`: keep `clockOffsetMs`; game and clip windows apply it when |offset| > 2 s (or refuse above the agreed limit) — `clock.js`; > 30 s: error log, the game/save fails with a reason staff can act on, heartbeat `clockStatus: "refused"`

### Heartbeat
- [x] `health.js` `sampleHealth`: add process uptime, RSS, pm2 restart count (from `PM2_*` env / `process.env.restart_time` if available, else a counter in `DATA_DIR`), running ffmpeg count, last disk-write error, buffer size on disk, clock offset — plus `jobsMb`, `diskCriticalMb`, `diskCritical`, `writeKbps`, `clockStatus`
- [x] API: accept and store the new fields; heartbeats without them still accepted — `devices.lastStatus` is JSON: no migration; tested in `venue-alerts.test.js`. DISK_LOW also opens on `diskCritical`; CLOCK_OFF says corrected / refused
- [x] Dashboard box card shows them ("—" for old boxes)

## Acceptance

- [ ] Near-full disk: space freed within seconds, recording continues, Dashboard warns
- [ ] 12 cameras + 6-hour game: live view stays smooth
- [ ] After a 10-minute API outage boxes reconnect spread out
- [ ] A 10 s clock offset still gives correct game and save windows; offset shown
- [ ] Dashboard box card shows the new fields

## Wrap-up

- [x] `cd edge && npm run lint && npm test` passes — 361 tests (one older BUG-040 timing test flakes under full-suite load, on the base commit too)
- [x] `cd edge && npm run smoke` passes — SMOKE OK 2026-12-03 (ffmpeg 9.0.2): live view, venue and player restreams, clip, both game copies, resumable and Drive uploads. The smoke had been failing since BUG-045 refused its `rtmp://127.0.0.1` stand-in; `Restreams` now takes a `streamProblem` check (default BUG-045's), which only the smoke swaps
- [x] `cd back && npm run lint && npm test` passes — 725 tests
- [x] `cd front && npm run lint && npm run build` passes
- [x] Migration applied, or noted as pending for deploy (only if health storage needs one) — none needed
- [ ] Rolled out to every box; `npm run boxes` shows the new agent version
- [x] Changelog entry added (`ref: CR-053`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
