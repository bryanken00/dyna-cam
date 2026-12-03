# BUG-045 · A player's own stream address can point the recorder box into the venue's network

> **Status:** Open · **Severity:** Medium · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI)
> **Fix checklist:** [fix.md](fix.md)
> **Source:** [system review 2026-12-03](../../system-review-2026-12-03.md) · [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md)

## Summary

A player's "Other" stream address only has to start with `rtmp://` or `rtmps://`. Anyone with a
game link or a stream-setup code can save `rtmp://192.168.1.10:8080/x`, and the recorder box —
which sits on the venue LAN next to the cameras — opens a connection there. That's blind SSRF
from inside the venue network.

## Where

- **Page / screen / endpoint:** game page / stream setup → own stream, platform `OTHER` · `/api/v1/public/sessions/:shareToken/…`, `/api/v1/public/stream-setup/…`; the box's restream job
- **Account / role:** anyone holding the game link or a stream-setup code
- **Recorder box (edge only):** all venues, current agent

## Steps to reproduce

1. On a recording game's page, add your own stream with platform Other and address `rtmp://192.168.1.1:80/live/key`.
2. Watch the box's logs / the stream status: the box's ffmpeg connects to the LAN address.

## Expected

Only public internet hosts on normal RTMP(S) ports are accepted, checked both when saved (API)
and when the box resolves the host (DNS can point anywhere).

## Actual

Any host and port is accepted and dialled by the box.

## Root cause

- API: `rtmpAddress` only checks the scheme, a hostname and a path
  ([public.validator.js:64-75](../../../back/server/src/validators/public.validator.js#L64-L75)),
  used for `OTHER` at [:84](../../../back/server/src/validators/public.validator.js#L84).
- Box: `isStreamUrl` only checks the URL shape
  ([restream.js:53](../../../edge/src/restream.js#L53), used at [:603](../../../edge/src/restream.js#L603)).
- Hypothesis: the stream status / error text shown back on the game page differs between
  "connection refused" and "timed out", which would let the caller map open ports. Not traced.

## Resolution

—
