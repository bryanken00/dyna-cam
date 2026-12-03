# CR-053 · Recorder box: keep up under load and report more

> **Status:** In progress · **Requested:** 2026-12-03 · **Requested by:** bryanken00, DGSI · **Size:** L
> **Checklist:** [checklist.md](checklist.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) · **Related:** [system review 2026-12-03](../../system-review-2026-12-03.md), CR-008 (box health), CR-040 (videos on the box), CR-044 (secure recorder box), [BUG-038](../../bug-reports/BUG-038-box-loses-kept-videos/bug.md)

## Requested change

Make the recorder box safe to run at bigger venues and across many venues:

- It notices a filling disk in seconds, not a minute, and frees space before recording stops.
- It stays responsive with many cameras and long games.
- After an API outage, the boxes don't all retry at the same moment.
- Game and clip times stay right when the box's clock drifts.
- Its heartbeat tells us enough to spot a sick box from the Dashboard without going on site.

## Today

- Free disk space is checked once a minute, and "critical" means under 500 MB. Twelve cameras can
  fill 500 MB in about 80 seconds. The rolling buffer is pruned by age only, never by size, and job
  folders aren't counted.
- Every 5 seconds, each camera rebuilds its segment timing with a calculation that grows with the
  square of the number of segments, and rewrites the whole index file. 10,800 segments take about
  0.2 s per camera on a laptop, which can stall the live view.
- Retries after errors double each time, but every box uses the same delays, so a fleet retries in
  step after an outage.
- The box measures its clock offset against the API and only logs a warning.
- The heartbeat sends disk, memory, load, the machine's uptime, the job backlog and kept-video
  counts.

## Why

Recording is the product. A full disk or a stalled box means a game with no video, and we only
find out when a player complains. As venues add courts and boxes, these limits are hit more often.

## Scope

**In**

- Faster disk checks, a smarter critical level, size-based pruning as a last resort, and counting
  job folders.
- Faster segment timing and smaller index writes.
- Random jitter on retry delays.
- Correcting game and clip windows for clock offset.
- More heartbeat fields, and showing them on the Dashboard's box card.

**Out**

- Automatic agent updates (a separate plan, in PLAN-011's backlog).
- Pulling logs from a box remotely (backlog).
- The data-loss fixes (BUG-038) and the 401 fix (BUG-037).

## Acceptance criteria

- With the disk nearly full, the box frees space from the oldest buffer footage within seconds,
  keeps recording, and the Dashboard shows the warning.
- A box with 12 cameras and a 6-hour game keeps its live view smooth (no multi-second pauses).
- After the API is down for 10 minutes and comes back, boxes reconnect spread out over time, not
  all at once.
- A box whose clock is 10 seconds off still cuts games and saves at the right moments, and the
  Dashboard shows the offset.
- The Dashboard's box card shows agent uptime, memory use, restarts, how many ffmpeg processes are
  running, the last disk-write error, and the buffer size.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Admin → Dashboard box card / box health (new fields) |
| Data | Heartbeat payload gains fields; stored in the existing box health record (check whether it's a JSON column or needs a migration) |
| Build / rollout | **Recorder box update** at every venue. Old boxes keep working: the API must accept heartbeats without the new fields and show "—" for them |
| Permissions | none |
| Existing users | none visible except more box details; clip/game windows may shift by the measured clock offset (more accurate) |
| Size | L: several edge modules (recorder, segments, util, sync, health), a small API/Dashboard change, tests and a smoke run |

## Open questions

- [x] Critical level? **Both — whichever is larger: a percentage of the disk (default 5%) or about 2 minutes of writing at the box's measured rate** (default taken 2026-12-03).
- [x] Clock offset? **Correct windows automatically up to 30 s; above 30 s refuse to cut and raise an alert** (default taken 2026-12-03).
- [x] Size pruning? **Only plain buffer — never segments inside a game's keep window** (default taken 2026-12-03).

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-03 | Approved with PLAN-011 |

## Revisions

- 2026-12-03: Built (edge, API, Dashboard). The critical level also has an **emergency** tier
  (about 2 minutes of writing, never under 500 MB): above it only plain buffer and videos already on
  Drive are freed; game footage and videos not on Drive go only below it, as under the old fixed
  500 MB — so the larger 5% level never deletes more than before. A clock more than 30 s off fails
  the game or save with a reason staff can act on, logs an error and reports `clockStatus:
  "refused"` (Dashboard + the CLOCK_OFF alert text); the separate error report to Discord is
  CR-055. No migration: the heartbeat health is stored in the JSON `devices.lastStatus`.
