---
type: improved
impact: patch
audience: internal
ref: CR-055
---

The team is now told in Discord when the server or a venue's recorder box hits an error. The
server's background work (booking reminders, Drive links, venue alerts) runs safely when more than
one server copy is running. A booking email that fails during a brief email outage is sent a few
minutes later.

## Dev notes

- back/: migration **060** (`job_runs`, `rate_limits`, `bookings.emailRetryKind/emailRetries/emailRetryAt`) — run `./push.sh --prod --migrate` (backward compatible).
- back/: set `ALERT_DISCORD_WEBHOOK_URL` in production (alerts for API 5xx, failed jobs, crashes and box errors; one per kind per 10 min). Optional: `ALERT_ERROR_WINDOW_MINUTES` (10), `ALERT_ERROR_MAX_PER_WINDOW` (20), `RATE_LIMIT_DEVICE_ERRORS_POINTS` (60 per box per hour).
- back/: set `RATE_LIMIT_STORE=mysql` in production; the `redis` option and `REDIS_*` / `RATE_LIMIT_REDIS_*` variables are gone.
- back/: logs are JSON lines (files, and the console outside development) with `requestId`, `companyId`, `accountId` / `playerId`; one access line per request replaces morgan in production.
- back/: jobs run through `utils/jobRunner.js` (`GET_LOCK`, one run at a time, and once per interval across every process — a tick skips when another process started the job within the interval); `/health` adds `jobs` and answers 503 `degraded` when a job's last success is older than 5 × its interval — point the uptime monitor at `/health` (runbook §15).
- back/: new `POST /api/v1/device/errors` (Device token, rate-limited).
- back/: a request body the API can't read (malformed JSON, over 2 MB, a cut-off upload) now answers 400 / 413 instead of 500, so it never raises an alert.
- edge/: the box reports its own errors to the API (`src/errorReport.js`, no new dependency); needs the box updated at every venue to take effect — older boxes keep working without it.
- CI: `.github/workflows/ci.yml` (back with MySQL, edge, front, web-app) and `.github/dependabot.yml`.
