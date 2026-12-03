# BUG-051 · Successful sign-in calls use up the sign-in limit

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-12-03 · **Reported by:** PLAN-011 acceptance run (browser checks)
> **Fix checklist:** [fix.md](fix.md)

## Summary

The sign-in limit (10 per 15 minutes per address, then a 15-minute block) is meant to count only
failed attempts. When limits are kept in memory, the default and what dev uses, every successful call counts too. That covers loading
the sign-in page, signing in, refreshing the session and signing out. Staff who share one venue
address, or one person who signs in and out a few times, get "Too many authentication attempts"
and are blocked for 15 minutes.

## Where

- **Page / screen / endpoint:** every route behind `authLimiter`:
  - Admin `/api/v1/admin/auth/{csrf-token, login, refresh, …}` ([auth.controller.js:148](../../../back/server/src/controllers/v1/auth/auth.controller.js#L148), 165, 286, 737)
  - Back office `/api/v1/backoffice/auth/*` ([backoffice/auth.controller.js:200](../../../back/server/src/controllers/v1/backoffice/auth.controller.js#L200) and the routes below it)
- **Account / role:** any staff account or super admin.
- **Environment:** any API with `RATE_LIMIT_STORE` unset or `memory` (the default; dev). Production should run `RATE_LIMIT_STORE=mysql` (CR-055), where it most likely works (see Root cause).

## Steps to reproduce

1. Run the API with `RATE_LIMIT_STORE` unset.
2. Call `GET /api/v1/admin/auth/csrf-token` four times from one address.
3. Look at the `RateLimit-Remaining` header on each reply.

## Expected

Each call succeeds and its point is given back, so `RateLimit-Remaining` stays at 10.

## Actual

`RateLimit-Remaining` 9, 8, 7, 6 (seen 2026-12-03 in the PLAN-011 browser run). After about 10
successful calls the address is blocked for 15 minutes with 429. One sign-in from a fresh page
costs two or three points: the CSRF fetch, the login, and the login retried after the first CSRF 403.

## Root cause

The refund goes to a different limiter from the one that took the point.

- [rateLimiter.js:90](../../../back/server/src/middlewares/rateLimiter.js#L90): the middleware takes
  points from `createLimiter(profileName, options)`. For `authLimiter` the options are
  `{ message, skipSuccessfulRequests: true }`
  ([rateLimiter.js:183-186](../../../back/server/src/middlewares/rateLimiter.js#L183-L186)).
- [rateLimiter.js:130](../../../back/server/src/middlewares/rateLimiter.js#L130): on a 2xx it calls
  `reward(profileName, key, 1)`.
- [rateLimiterService.js:353-356](../../../back/server/src/utils/rateLimiterService.js#L353-L356):
  `reward()` calls `createLimiter(profileName)` with **no options**.
- [rateLimiterService.js:149](../../../back/server/src/utils/rateLimiterService.js#L149): limiters
  are cached under `` `${profileName}-${JSON.stringify(options)}` ``. So `reward()` gets the cache
  entry `auth-{}`, a second limiter, while the middleware's is
  `auth-{"message":"…","skipSuccessfulRequests":true}`.
- A `RateLimiterMemory` keeps its counts inside the instance, so the point is given back to a
  counter nobody reads.

With `RATE_LIMIT_STORE=mysql` both limiters are separate objects. But they share the `rate_limits`
table and the same key prefix (`rl:auth`, the options don't override it), so the refund lands on
the same row. Confirmed 2026-12-03: the new test passes on the MySQL store with and without the
fix. Production (MySQL, CR-055) was not affected.

The same mismatch affects any other limiter that uses `skipSuccessfulRequests` or
`skipFailedRequests`. Today `authLimiter` is the only one.

## Resolution

Fixed 2026-12-03: [rateLimiter.js](../../../back/server/src/middlewares/rateLimiter.js) gives the
point back to the limiter that took it (`limiter.reward(key, 1)`), not the service's
`reward(profileName)`. `tests/sign-in-limit.test.js` checks that successful calls leave
`RateLimit-Remaining` unchanged and a wrong password still counts. It fails without the fix.
Live: sign-in, CSRF fetches and logout held `remaining` steady; only the refused first login
counted.
