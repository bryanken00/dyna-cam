# BUG-045 · A player's own stream address can point the recorder box into the venue's network

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI)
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
- Hypothesis checked: "refused" and "timed out" both read "Can't reach …", but a host that answers
  gave other messages ("refused the stream key", "Connection to … dropped", "Secure connection …
  failed", or ffmpeg's own last line) — enough to tell an open port from a closed one. Now one
  message for a player's own server.

## Resolution

Fixed 2026-12-03 on `fix/review-2026-12-03-security`. **Decided 2026-12-03: the rule applies to
players' own streams only** — staff court streams may point at a server of the venue's own.

1. API (`server/src/utils/streamHost.js`, used by `rtmpAddress` in `public.validator.js`): refuses
   user:password, ports other than 1935 / 443 / none, IP literals in private, loopback, link-local,
   CGNAT, "this network", documentation, benchmarking, multicast and reserved ranges (IPv4, IPv6,
   IPv4-mapped and NAT64), one-label names, `localhost` and local suffixes (`.local`, `.lan`,
   `.internal`, `.home.arpa`…), and number-only names ffmpeg would read as an IP.
2. Box (`edge/src/streamHost.js`, `Restreams`): the same address check, then the host is resolved
   (`dns.lookup`, all addresses) and the stream refused if any address is private — before ffmpeg
   starts and again every minute while it runs (a stream whose name moved into the LAN is
   stopped). A name that doesn't resolve is refused ("Can't find the stream server"), retried after
   15 s. Facebook and YouTube aren't looked up. A slow lookup never holds up the tick.
3. A player stream to a server other than Facebook / YouTube reports one message for every
   failure ("Couldn't stream to <host> — check the address and stream key"); the detail goes to
   the box log only.

Left: a name re-pointed between the box's lookup and ffmpeg's own (milliseconds) isn't caught; the
minute re-check stops it afterwards.

Tests: `back/tests/stream-host.test.js`, `back/tests/session-streams.test.js`,
`edge/test/streamHost.test.js`, `edge/test/restream.test.js` ("own server checks (BUG-045)").
