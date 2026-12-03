---
type: security
impact: patch
audience: user
ref: BUG-043
---

Guessing your current password on the Change password form now counts toward the same sign-in
lock as a wrong sign-in, and repeated tries are slowed down. Limits on sign-in and other forms now
always count the real visitor, so they can no longer be dodged.

## Dev notes

- back/: new `TRUST_PROXY` in `.env` — set `loopback` behind nginx on the same server (the runbook
  does). Unset: one proxy hop is trusted, or none when the API serves HTTPS itself (`certPath`).
  `true` is read as one hop, never "trust everyone" (`server/src/utils/trustProxy.js`).
- back/: every rate limit keys on `getClientKey(req)` — `req.ip` only (no raw forwarding headers),
  IPv6 grouped by /64.
- back/: `PUT /admin/auth/me/password` and `PUT /backoffice/auth/me/password` are rate-limited and
  count a wrong current password like a failed sign-in (423 `ACCOUNT_LOCKED` once locked; audit
  `PASSWORD_CHANGE_FAILED`).
- Tests: `back/tests/client-ip.test.js`.
