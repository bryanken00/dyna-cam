---
type: fixed
impact: patch
audience: user
ref: BUG-051
---

Staff and super admins are no longer blocked for 15 minutes after a few normal sign-ins, sign-outs
and page loads. Only wrong sign-in attempts count towards the limit now.

## Dev notes

- back/: `middlewares/rateLimiter.js` gives a successful call's point back to the limiter that
  took it. The service's `reward(profileName)` was a second limiter, so with the in-memory store
  (`RATE_LIMIT_STORE` unset) every success counted. The MySQL store was not affected (both
  limiters share the `rate_limits` row). Test: `tests/sign-in-limit.test.js`.
