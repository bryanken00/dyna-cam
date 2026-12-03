# BUG-040 · Recorder box minor issues (system review 2026-12-03)

> **Status:** Fixed · **Severity:** Low · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI)
> **Fix checklist:** [fix.md](fix.md)
> **Source:** [system review 2026-12-03](../../system-review-2026-12-03.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md)

## Summary

Five small recorder-box defects, each fixed on its own line in [fix.md](fix.md):

1. **Sync timers pile up:** every heartbeat and config refresh adds a new timer handle to a list
   that is never trimmed. The list grows for as long as the box runs.
2. **A stuck restream is never killed on re-sign:** when a player's own stream is restarted for a
   new signed link, the box sends SIGTERM and then never escalates. An ffmpeg stuck on an RTMP
   write stays up forever.
3. **RTSP password masking misses some passwords:** a password with `/` or a space reaches the
   logs unmasked.
4. **Out-of-date error messages:** enrolment errors still tell the installer to copy the API's
   `RECORDER_ENROLL_KEY`, which was removed in PLAN-008 phase F (the enroll key is now the
   company's, from the back office).
5. **Crash loops re-lock cameras:** the BUG-002 slow retry after a refused camera sign-in is kept
   only in memory. If the agent crash-loops (pm2 restarts it every 5 s), each start signs in again
   straight away, and a Tapo camera locks itself again.

## Where

- **Page / screen / endpoint:** recorder box: `sync.js`, `restream.js`, `util.js`, `credentials.js`, `config.js`, `recorder.js`, `ecosystem.config.cjs`
- **Account / role:** —
- **Environment:** every venue
- **Recorder box (edge only):** all current agent versions

## Steps to reproduce

1. Run the agent for a day; inspect `DeviceSync.timers.length` (grows by one per heartbeat and per refresh).
2. Start a player's own stream to an RTMP server that stops reading; wait for the re-sign time → the old ffmpeg never exits.
3. Log `maskCredentials("rtsp://admin:pa/ss@10.0.0.2/stream")` → the password shows.
4. Start a box with a short or wrong `ENROLL_KEY` → the message names `RECORDER_ENROLL_KEY`.
5. Give a camera a wrong password and make the agent crash on start → the camera is signed into every ~5 s.

## Expected

One timer per loop; a stuck restream killed within seconds; every RTSP password masked; messages
that match the company enroll key; refused sign-ins stay slow across restarts.

## Actual

As listed in the summary.

## Root cause

1. [sync.js:225-237](../../../edge/src/sync.js#L225-L237): `run` pushes a new `setTimeout` onto
   `this.timers` after each run; nothing removes the old handle. `stop()`
   ([sync.js:243-246](../../../edge/src/sync.js#L243-L246)) clears them all, but only at shutdown.
2. [restream.js:432-436](../../../edge/src/restream.js#L432-L436): on re-sign `killReason` is set and
   SIGTERM sent; on every later tick `if (this.killReason) return;` exits before the stall check
   that would SIGKILL ([restream.js:438-445](../../../edge/src/restream.js#L438-L445)).
3. [util.js:25](../../../edge/src/util.js#L25): the userinfo pattern `([^\s/]*)@` stops at the first
   `/` or whitespace, so it doesn't match `admin:pa/ss@…` or `admin:p ss@…`.
4. [credentials.js:68](../../../edge/src/credentials.js#L68), [credentials.js:95](../../../edge/src/credentials.js#L95),
   [config.js:65](../../../edge/src/config.js#L65), [config.js:80](../../../edge/src/config.js#L80),
   [config.js:86](../../../edge/src/config.js#L86) still name `RECORDER_ENROLL_KEY`.
5. [recorder.js:348-349](../../../edge/src/recorder.js#L348-L349): `this.refusals` lives on the
   in-memory recorder object only. [ecosystem.config.cjs](../../../edge/ecosystem.config.cjs) restarts
   on a fixed `restart_delay: 5000` with no `exp_backoff_restart_delay`.

## Resolution

Sync keeps one timer per loop; a restream that ignores the re-sign SIGTERM is SIGKILLed after 5 s; RTSP passwords with `/`, `@` or a space are masked; enroll-key messages point at the back office; camera refusal counts survive restarts (`refusals.json`) and pm2 restarts with exponential backoff.
