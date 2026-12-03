# CR-055 · Error monitoring, searchable logs and safe background jobs

> **Status:** In progress · **Requested:** 2026-12-03 · **Requested by:** bryanken00, DGSI · **Size:** L
> **Checklist:** [checklist.md](checklist.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) · **Related:** [system review 2026-12-03](../../system-review-2026-12-03.md), [PLAN-010](../../plans/PLAN-010-qa-bug-fixes/plan.md) (Sentry left open), [BUG-046](../../bug-reports/BUG-046-link-tokens-in-logs-and-sentry/bug.md)

## Requested change

Know about problems before venues call: errors from the API and the recorder boxes are written to
the log files and raise a Discord alert; logs can be searched by request, company and venue; the background jobs
can't run twice or overlap; the health check says when a job has stopped; booking emails survive a
short email-provider outage; and every change is checked automatically before it ships.

## Today

- Only the two web apps report errors to Sentry. The API and the boxes write text log files; the
  boxes' health goes to Discord alerts.
- Log lines are plain text, and the request ID only appears on error lines.
- The minute jobs (bookings, Drive jobs, venue alerts, clips) run on a timer in every API process,
  with nothing stopping two processes — or a slow run and the next one — from working at once.
- The health check only says whether the database answers.
- Rate limits are counted in memory, so a second API process has its own counts.
- A booking email that fails to send is never retried, even if the provider was only down for a
  minute.
- Tests and lint run only when someone runs them by hand.

## Why

The platform now takes real money for many companies. A stuck job (holds never expiring, refunds
never sent, Drive uploads never opened) or a burst of 500s today goes unnoticed until a venue
complains. A second API instance — needed for uptime — isn't safe until jobs and limits are
shared.

## Scope

**In**

- Error alerts for the API and the recorder box through the existing Discord webhook (`lib/discord/webhook.js`), rate-limited and with tokens scrubbed (uses BUG-046's scrubber); no Sentry for the API or boxes (owner, 2026-12-03)
- Structured (JSON) logs with request, company and venue on every line
- One-at-a-time jobs across processes, and no overlapping runs
- Health check that includes each job's last successful run
- Shared rate-limit counts in production
- Retry for booking emails that failed for a temporary reason
- Automatic checks (lint, tests, builds) on every push

**Out**

- Shipping logs to a hosted log service — logs stay in rotated files on the server for now (owner, 2026-12-03); the JSON format makes a later move a config step
- Sentry (or another error tracker) for the API and boxes (owner, 2026-12-03)
- Moving uploads to object storage (needed before scaling out; separate CR when scaling is planned)
- Backups and deploy changes (BUG-041 / CR-054)

## Acceptance criteria

- A deliberate error in the API or on a box shows up as a Discord alert within a minute and in the log file, with no player or booking link in it; a burst of the same error sends one alert, not hundreds.
- A staff member's request can be found in the logs by its request ID, and all of a company's errors by the company.
- With two API processes running, each job runs once per minute, never twice at the same time.
- If the booking job stops, the health page reports it within a few minutes and the uptime monitor alerts.
- A booking confirmation that failed because the email provider was briefly down is sent on a later try; one sent to a bad address is not retried every minute.
- A push with a failing test or lint error is marked failed automatically.

## Impact

| Area | Detail |
| --- | --- |
| Screens | None (ops only) |
| Data | Possibly a `job_runs` table (job name, last start, last success, last error) — migration; a retry count / next-try column for booking emails (migration) |
| Build / rollout | API deploy; recorder box update for its error alerts (old boxes keep working); a GitHub Actions workflow file |
| Permissions | None |
| Existing users | No behaviour change |
| Size | L — six independent pieces, each S–M |

## Open questions

- [x] Error tracker for the API and boxes? **No Sentry — log files + Discord alerts only** (owner, 2026-12-03).
- [x] Log destination? **Files on the server for now** (JSON, rotated) (owner, 2026-12-03).
- [x] Rate-limit store? **`mysql`; remove the unused `redis` option** (default taken 2026-12-03).
- [x] Temporary vs permanent SendGrid failures? **Temporary: network error, timeout, 429, 5xx. Permanent: any other 4xx** (default taken 2026-12-03).
- [x] CI host? **GitHub Actions on the existing repo** (default taken 2026-12-03).

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-03 | Approved with PLAN-011; error reporting via log files + Discord, no Sentry |

## Revisions

- 2026-12-03 — built. **Job state lives in a `job_runs` table (migration 060), not in memory:** with `GET_LOCK` any API process may run a job, so only shared state lets `/health` in every process see who last ran it. `/health` watches the jobs scheduled in its own process; a job is stale past 5 × its interval, with the same grace after a restart (so a deploy's `/health` check doesn't fail on a success from before it). `driveJobs.js` is two jobs, `driveEmails` and `driveCleanup` (30 s each), so `driveCleanup.js` / `driveEmails.js` run through the runner without changes. Migration 060 also adds `rate_limits` (the MySQL rate-limit store) and the booking email retry columns (`emailRetryKind`, `emailRetries`, `emailRetryAt`; backoff 1, 5, 15, 30, 60 min, then given up with the claim kept). Also added: a crash (`uncaughtException` / `unhandledRejection`) sends an alert before the process exits; the box's errors go through `edge/src/errorReport.js` (≤ 1 per kind per 10 min, ≤ 30 an hour, pauses when the API is offline or answers 404 / 429); a client's `X-Request-Id` is kept only when ID-shaped. Not covered: the log context of upload routes after multer (the access line still has it); alert throttling is per process.
- 2026-12-03 — acceptance run found two defects, both fixed:
  - **Jobs ran once per process per interval.** `GET_LOCK` only stopped two runs at the same instant, and each process's timer ticks at its own moment. With 3 processes, every job ran 3 times a minute. Now a scheduled run checks `job_runs.lastStartAt` under the lock and skips when any process started the job less than its interval ago, less up to 5 s of slack (`scheduledGapMs`). That gives once per interval across every process.
  - **Requests the API couldn't read were answered 500 and sent alerts.** This covered malformed JSON, a body over 2 MB, and a cut-off multipart upload. Since CR-055 they also sent a Discord alert. They now answer 400 / 413 / 400 as the client's error: the body parser's own status in `config/express.js`, and busboy's "Unexpected end of form" and similar in `utils/file/uploads.js`.
  - Tests for both in `tests/job-runner.test.js`.
  - Left as is: a client-sent `X-Request-Id` of 20+ mixed characters shows as `[hidden]` in an alert (the same scrub as tokens). Nothing sets one today, and the log line keeps it.

