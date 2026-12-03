# BUG-043 · Rate limits can be dodged, and anyone can pause pairing for every company — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced the forged `X-Forwarded-For` bypass with `certPath` set, and the global pairing pause
- [ ] Root cause confirmed and written in bug.md

## Fix

- [ ] `config/express.js`: `trust proxy` from an env var (`TRUST_PROXY`, e.g. `loopback` behind nginx); when `certPath` is set and `TRUST_PROXY` isn't, trust nothing; document it in `.env.example` and the runbook
- [ ] `getClientKey`: use `req.ip` only (drop the header fallbacks), and group IPv6 addresses by /64
- [ ] Pairing: count wrong keys per client (IP or /64) with backoff instead of the global array; give `/pair/enroll` its own counter; keep a high global ceiling only as an alarm (log + alert), not a hard stop
- [ ] `PUT /me/password`: add `authLimiter`, and count a wrong `currentPassword` with `recordFailedLogin` (a locked account is refused like sign-in)

## Check nothing else broke

- [ ] Behind nginx, `req.ip` is still the real client (audit trail, login logs)
- [ ] Rate-limit allow-list for `/health` still works
- [ ] Searched other `keyGenerator`s and `x-forwarded-for` reads (`grep -rn "x-forwarded-for\|req.ip" back/server/src`) for the same assumption

## Tests

- [ ] API test: `getClientKey` groups two IPv6 addresses in one /64
- [ ] API test: wrong pairing keys from one client don't pause pairing for another
- [ ] API test: repeated wrong `currentPassword` → 429 / locked; the right one still works

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-043`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
