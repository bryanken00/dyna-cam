# CR-053 · Recorder box: keep up under load and report more — Checklist

> Request: [request.md](request.md)

## Before starting

- [ ] Approved (see request.md → Approval)
- [ ] Open questions answered

## Build

### Disk
- [ ] `recorder.js` `startTicker`: check disk every 5 s (was 60 s, [recorder.js:655](../../../edge/src/recorder.js#L655)); `statfs` is cheap
- [ ] `config.js`: critical level from the chosen rule (percentage and/or write rate) instead of a fixed `DISK_CRITICAL_MB` 500 ([config.js:228](../../../edge/src/config.js#L228)); keep the env override
- [ ] Under critical: prune the oldest plain-buffer segments by size until above the level (respecting the answer on keep windows), log what was removed
- [ ] Count `jobs/` and kept videos in the disk report
- [ ] `videos.js`: run the kept-video cleanup when disk goes critical, not only every 5 min ([videos.js:28](../../../edge/src/videos.js#L28))

### Segment timing
- [ ] `segments.js` `anchors()` ([segments.js:127-145](../../../edge/src/segments.js#L127-L145)): sort each run by start time and use a sliding window (O(n log n))
- [ ] `segments.js` `loadTimeline`: append new rows to the index instead of rewriting the whole file each tick ([segments.js:204](../../../edge/src/segments.js#L204)); compact occasionally
- [ ] Benchmark test: 10,800 segments stay under a few ms

### Retries and clock
- [ ] `util.js` `backoffMs`: full jitter (`random(0, capped)`), used by polls, uploads and enrolment
- [ ] Honour an API `Retry-After` header on 429/503
- [ ] `sync.js`: keep `clockOffsetMs`; game and clip windows apply it when |offset| > 2 s (or refuse above the agreed limit)

### Heartbeat
- [ ] `health.js` `sampleHealth`: add process uptime, RSS, pm2 restart count (from `PM2_*` env / `process.env.restart_time` if available, else a counter in `DATA_DIR`), running ffmpeg count, last disk-write error, buffer size on disk, clock offset
- [ ] API: accept and store the new fields; heartbeats without them still accepted
- [ ] Dashboard box card shows them ("—" for old boxes)

## Acceptance

- [ ] Near-full disk: space freed within seconds, recording continues, Dashboard warns
- [ ] 12 cameras + 6-hour game: live view stays smooth
- [ ] After a 10-minute API outage boxes reconnect spread out
- [ ] A 10 s clock offset still gives correct game and save windows; offset shown
- [ ] Dashboard box card shows the new fields

## Wrap-up

- [ ] `cd edge && npm run lint && npm test` passes
- [ ] `cd edge && npm run smoke` passes
- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] Migration applied, or noted as pending for deploy (only if health storage needs one)
- [ ] Rolled out to every box; `npm run boxes` shows the new agent version
- [ ] Changelog entry added (`ref: CR-053`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
