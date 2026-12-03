# BUG-043 · Rate limits can be dodged, and anyone can pause pairing for every company

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI)
> **Fix checklist:** [fix.md](fix.md)
> **Source:** [system review 2026-12-03](../../system-review-2026-12-03.md) · [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md)

## Summary

The per-IP limits that protect sign-in, pairing, Find a game and booking can be dodged (a forged
`X-Forwarded-For` when the API serves HTTPS itself; a fresh IPv6 address per request). The
pairing pause is one global counter, so anyone can block device pairing and recorder-box
enrolment for every company. Changing your own password has no limit at all.

## Where

- **Page / screen / endpoint:** every per-IP limited route (`/auth/login`, `/pair/app`, `/pair/enroll`, `/public/games/:payCode`, `/public/book/...`); `PUT /api/v1/auth/me/password`
- **Account / role:** anyone (no login) · any signed-in staff user for the password change
- **Environment:** production; (a) only when the API is reached without a proxy (`certPath` set)

## Steps to reproduce

1. **Forged IP:** run the API with `certPath` (HTTPS directly, no nginx). Send `/auth/login`
   repeatedly with a different `X-Forwarded-For` header each time — never limited.
2. **IPv6:** from one /64, send each request from a different address — each gets its own bucket.
3. **Pairing pause:** send 100 wrong 6-digit keys to `/pair/app` within 10 minutes (spread over a
   few IPs). Every company's "Pair a device" and every box's enrolment now return 429.
4. **Password change:** with a valid access token, call `PUT /auth/me/password` with guesses for
   `currentPassword` — no limit, no failed-attempt count.

## Expected

Limits key on the real client (and on the account or player where there is one); IPv6 clients
are grouped by /64; a pairing attack slows only the attacker; password checks are limited like
sign-in.

## Actual

As in the steps.

## Root cause

- `trust proxy` is fixed at `1` ([express.js:30](../../../back/server/config/express.js#L30)),
  but [bin/www.js:117-121](../../../back/server/bin/www.js#L117-L121) can serve HTTPS directly. With
  no proxy in front, Express takes the client's own `X-Forwarded-For` as `req.ip`.
- `getClientKey` returns the raw IP
  ([rateLimiterService.js:314-324](../../../back/server/src/utils/rateLimiterService.js#L314-L324)) —
  no /64 grouping — and falls back to `x-real-ip` / `x-forwarded-for` headers.
- The pairing pause is a process-wide array: any wrong key from anyone counts
  ([pairing.controller.js:43-60](../../../back/server/src/controllers/v1/pairing/pairing.controller.js#L43-L60),
  `wrongKey` at [:62-71](../../../back/server/src/controllers/v1/pairing/pairing.controller.js#L62-L71)),
  and the same `pairingPaused` guards both `/app` (:76-78) and `/enroll` (:160-162).
- `PUT /me/password` has `requireAuth` and CSRF but no `authLimiter` and never calls
  `recordFailedLogin` ([auth.controller.js:728-745](../../../back/server/src/controllers/v1/auth/auth.controller.js#L728-L745)).

## Resolution

Fixed 2026-12-03 on `fix/review-2026-12-03-security`:

1. `trust proxy` comes from `TRUST_PROXY` (`server/src/utils/trustProxy.js`): unset → one hop, or
   none when `certPath` is set (the API is then the edge); `true` → one hop, never "everyone"; a
   number or a list (`loopback`, CIDRs). Documented in `back/.env.example` and runbook §4
   (`TRUST_PROXY=loopback`).
2. `getClientKey(req)` uses `req.ip` only and groups IPv6 by /64 (`ipKey`); every `keyGenerator`
   that used `req.ip` now uses it.
3. Pairing counts wrong keys per client and per kind (`/pair/app` and `/pair/enroll` apart):
   `PAIR_CLIENT_MAX_FAILURES` (10) in 10 minutes pauses only that client (429). `PAIR_MAX_FAILURES`
   is an alarm in the log, not a stop. Memory is capped (10,000 clients).
4. `PUT /me/password` (Admin and back office) runs `authLimiter` first, refuses a locked account
   (423) and counts a wrong current password with the sign-in counter (audit
   `PASSWORD_CHANGE_FAILED`, then `ACCOUNT_LOCKED`).

Tests: `back/tests/client-ip.test.js`, `pairing-limits.test.js`, `pairing-pause.test.js`.
