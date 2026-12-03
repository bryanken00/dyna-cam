# BUG-051 · Successful sign-in calls use up the sign-in limit — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced with the steps in bug.md: `RateLimit-Remaining` 9, 8, 7, 6 on four successful `csrf-token` calls (PLAN-011 browser run, 2026-12-03)
- [x] Root cause confirmed in the code and written in bug.md (memory store; the MySQL store was never affected — checked)

## Fix

- [x] `back/server/src/middlewares/rateLimiter.js`: refund on the middleware's own limiter, `limiter.reward(key, 1)` (the one `consume` used), not the service's `reward(profileName, …)`
- [x] `back/server/src/utils/rateLimiterService.js`: `reward()` kept. With `consume` / `penalty` / `block` it's the service's by-profile API on the profile's plain limiter, so it's consistent with those. The middleware no longer uses it
- [x] API test: with the memory store, successful `csrf-token` and login calls leave `RateLimit-Remaining` unchanged; a wrong password still counts — `tests/sign-in-limit.test.js` (fails without the fix)
- [x] Check the MySQL store too: the same test on `RATE_LIMIT_STORE=mysql` passes with and without the fix, so production wasn't affected

## Check nothing else broke

- [x] Searched for other `skipSuccessfulRequests` / `skipFailedRequests` users and other `reward(` calls: `authLimiter` is the only one; no other `reward(` caller
- [x] CR-056's per-account slow-down (`LOGIN_SLOW_DOWN`) still applies after wrong passwords, and the per-IP limit still counts failed sign-ins (`account-security.test.js` and the new test)
- [x] Back-office sign-in, TOTP and recovery-code routes (same `authLimiter`) still limited: same middleware, failures still keep their point

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes: 770/770, 12 older warnings
- [x] The steps in bug.md no longer reproduce: live 2026-12-03, `remaining` stayed at 8 across sign-in, CSRF fetches and logout
- [x] Changelog entry added (`type: fixed`, `ref: BUG-051`): `docs/changelog/unpublished/2026-12-03-sign-in-limit-successes.md`
- [x] `bug.md` status set to `Fixed`, Resolution filled
