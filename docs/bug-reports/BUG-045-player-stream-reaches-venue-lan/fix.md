# BUG-045 · A player's own stream address can point the recorder box into the venue's network — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with a LAN address against a local box — by the edge test (a name resolving to 192.168.1.10 / fd00::5); not tried on a real box
- [x] Checked whether the stream status text reveals open/closed ports (confirm or drop the hypothesis in bug.md) — confirmed (see Root cause); fixed by item 3

## Fix

- [x] API `rtmpAddress`: refuse IP-literal hosts in private, loopback, link-local, CGNAT and multicast ranges (IPv4 and IPv6), `localhost` / `.local` names, and ports other than 1935 / 443 / none (allow-list agreed in PLAN-011)
- [x] Box `restream.js`: before starting ffmpeg, resolve the host and refuse any private / loopback / link-local address (same ranges); show the player "That stream address isn't allowed"
- [x] Stream errors shown on the game page are one generic message, not ffmpeg's connection error — for servers other than Facebook / YouTube
- [x] Shared range list: one helper per side (`back/server/src/utils/…`, `edge/src/…`), unit-tested — `back/server/src/utils/streamHost.js`, `edge/src/streamHost.js`

## Check nothing else broke

- [x] Facebook (`rtmps://live-api-s.facebook.com:443/rtmp/…`) and YouTube (`rtmp://a.rtmp.youtube.com/live2/…`) still accepted — tested on both sides
- [x] Venue court streams set by staff (`courts[].stream.rtmpUrl`) — decide whether the same rule applies (staff-entered; may be left open) — decided: players only

## Tests

- [x] API test: `rtmp://192.168.1.1/x`, `rtmp://[::1]/x`, `rtmp://localhost/x`, `rtmp://10.0.0.5:8080/x` refused; Facebook/YouTube accepted
- [x] Edge test: a host resolving to a private address is refused before ffmpeg starts

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd edge && npm run lint && npm test` passes
- [ ] Box update rolled out (old boxes keep working: the API check alone already blocks new bad addresses) — with the next box release
- [x] Changelog entry added (`type: fixed`, `ref: BUG-045`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
