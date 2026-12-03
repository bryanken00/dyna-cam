# BUG-045 · A player's own stream address can point the recorder box into the venue's network — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with a LAN address against a local box
- [ ] Checked whether the stream status text reveals open/closed ports (confirm or drop the hypothesis in bug.md)

## Fix

- [ ] API `rtmpAddress`: refuse IP-literal hosts in private, loopback, link-local, CGNAT and multicast ranges (IPv4 and IPv6), `localhost` / `.local` names, and ports other than 1935 / 443 / none (allow-list agreed in PLAN-011)
- [ ] Box `restream.js`: before starting ffmpeg, resolve the host and refuse any private / loopback / link-local address (same ranges); show the player "That stream address isn't allowed"
- [ ] Stream errors shown on the game page are one generic message, not ffmpeg's connection error
- [ ] Shared range list: one helper per side (`back/server/src/utils/…`, `edge/src/…`), unit-tested

## Check nothing else broke

- [ ] Facebook (`rtmps://live-api-s.facebook.com:443/rtmp/…`) and YouTube (`rtmp://a.rtmp.youtube.com/live2/…`) still accepted
- [ ] Venue court streams set by staff (`courts[].stream.rtmpUrl`) — decide whether the same rule applies (staff-entered; may be left open)

## Tests

- [ ] API test: `rtmp://192.168.1.1/x`, `rtmp://[::1]/x`, `rtmp://localhost/x`, `rtmp://10.0.0.5:8080/x` refused; Facebook/YouTube accepted
- [ ] Edge test: a host resolving to a private address is refused before ffmpeg starts

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd edge && npm run lint && npm test` passes
- [ ] Box update rolled out (old boxes keep working: the API check alone already blocks new bad addresses)
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-045`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
