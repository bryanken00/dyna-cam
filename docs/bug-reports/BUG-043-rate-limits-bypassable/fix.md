# BUG-043 · Rate limits can be dodged, and anyone can pause pairing for every company — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced the forged `X-Forwarded-For` bypass with `certPath` set, and the global pairing pause — confirmed from the code (`trust proxy` was on whatever the setup, and `getClientKey` read `X-Forwarded-For` itself); the tests send forged headers
- [x] Root cause confirmed and written in bug.md

## Fix

- [x] `config/express.js`: `trust proxy` from an env var (`TRUST_PROXY`, e.g. `loopback` behind nginx); when `certPath` is set and `TRUST_PROXY` isn't, trust nothing; document it in `.env.example` and the runbook
- [x] `getClientKey`: use `req.ip` only (drop the header fallbacks), and group IPv6 addresses by /64
- [x] Pairing: count wrong keys per client (IP or /64) with backoff instead of the global array; give `/pair/enroll` its own counter; keep a high global ceiling only as an alarm (log + alert), not a hard stop
- [x] `PUT /me/password`: add `authLimiter`, and count a wrong `currentPassword` with `recordFailedLogin` (a locked account is refused like sign-in)

## Check nothing else broke

- [x] Behind nginx, `req.ip` is still the real client (audit trail, login logs) — unchanged default (one hop); the runbook now sets `loopback`
- [x] Rate-limit allow-list for `/health` still works — it skips by path, not by IP
- [x] Searched other `keyGenerator`s and `x-forwarded-for` reads (`grep -rn "x-forwarded-for\|req.ip" back/server/src`) for the same assumption — no header reads left; `req.ip` elsewhere is for logs, audit and the CSRF session key

## Tests

- [x] API test: `getClientKey` groups two IPv6 addresses in one /64
- [x] API test: wrong pairing keys from one client don't pause pairing for another
- [x] API test: repeated wrong `currentPassword` → 429 / locked; the right one still works — locks at `LOGIN_MAX_FAILED_ATTEMPTS` (423), and the right password works once the lock is over

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] The steps in bug.md no longer reproduce — covered by the tests above
- [x] Changelog entry added (`type: fixed`, `ref: BUG-043`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
