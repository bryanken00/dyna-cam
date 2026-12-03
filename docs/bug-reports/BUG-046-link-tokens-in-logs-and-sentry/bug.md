# BUG-046 · Link tokens end up in server logs and in Sentry

> **Status:** Open · **Severity:** Medium · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI)
> **Fix checklist:** [fix.md](fix.md)
> **Source:** [system review 2026-12-03](../../system-review-2026-12-03.md) · [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) · hardening left open in [qa-security-review-2026-11-30](../../qa-security-review-2026-11-30.md)

## Summary

Many links in this system *are* the credential: a booking's manage link (cancel, check in), a
game's share link (End game, delete saves), the TV board link, a team invite. Those tokens are
written into the API's log files whenever a request fails, and both web apps send them to Sentry
in performance traces, session replays and breadcrumbs. Anyone with log or Sentry access can act
as the player.

## Where

- **Page / screen / endpoint:** API error logging; Sentry in `front/` (game, clip, board, booking pages) and `web-app/` (booking, team invite, Open Play)
- **Account / role:** anyone who can read the log files or the Sentry project
- **Environment:** production

## Steps to reproduce

1. In production, open `/booking/<manageToken>` on the player app and trigger any 4xx (e.g. a check-in too early).
2. Look at the API's error log: the line holds `/api/v1/public/bookings/<manageToken>/check-in`.
3. Open the Sentry project: the transaction name / replay URL holds `/booking/<manageToken>`.

## Expected

Tokens in paths are replaced (`/booking/:token`) before anything is logged or sent off the server
or browser; secret-named body fields are dropped from error logs.

## Actual

Full tokens are stored.

## Root cause

- Production morgan logs the URL of every 4xx/5xx
  ([express.js:43-60](../../../back/server/config/express.js#L43-L60)), and the error handler logs
  `req.originalUrl` for 5xx and 4xx
  ([express.js:320-335](../../../back/server/config/express.js#L320-L335)). Query strings too —
  Google's callback `code` / `state` and signed-upload signatures.
- `redact` drops fields whose name contains `password`, `token`, `secret`, `salt`, `streamkey`,
  `apikey` or is exactly `pin` / `code` / `key` / `otp`
  ([redact.js:15-23](../../../back/server/src/utils/redact.js#L15-L23)) — `enrollKey` and
  `verifier` match none of them.
- [front/src/config/sentry.js](../../../front/src/config/sentry.js) and
  [web-app/src/config/sentry.js](../../../web-app/src/config/sentry.js) enable
  `browserTracingIntegration` and `replayIntegration` with no `beforeSendTransaction` /
  `beforeBreadcrumb` scrubbing; `dataCollection` filters only query keys, not path segments, and
  `beforeSend` only drops some errors.

## Resolution

—
