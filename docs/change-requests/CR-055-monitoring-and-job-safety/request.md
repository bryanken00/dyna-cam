# CR-055 · Error monitoring, searchable logs and safe background jobs

> **Status:** Requested · **Requested:** 2026-12-03 · **Requested by:** bryanken00, DGSI · **Size:** L
> **Checklist:** [checklist.md](checklist.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) · **Related:** [system review 2026-12-03](../../system-review-2026-12-03.md), [PLAN-010](../../plans/PLAN-010-qa-bug-fixes/plan.md) (Sentry left open), [BUG-046](../../bug-reports/BUG-046-link-tokens-in-logs-and-sentry/bug.md)

## Requested change

Know about problems before venues call: errors from the API and the recorder boxes reach one
place with an alert; logs can be searched by request, company and venue; the background jobs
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

- Error reporting for the API and the recorder box, with tokens scrubbed (uses BUG-046's scrubber)
- Structured (JSON) logs with request, company and venue on every line
- One-at-a-time jobs across processes, and no overlapping runs
- Health check that includes each job's last successful run
- Shared rate-limit counts in production
- Retry for booking emails that failed for a temporary reason
- Automatic checks (lint, tests, builds) on every push

**Out**

- Shipping logs to a hosted log service (choice of service is an open question; the JSON format makes it a config step)
- Moving uploads to object storage (needed before scaling out; separate CR when scaling is planned)
- Backups and deploy changes (BUG-041 / CR-054)

## Acceptance criteria

- A deliberate error in the API or on a box shows up in the error tracker within a minute, with no player or booking link in it.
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
| Build / rollout | API deploy; recorder box update for its error reporting (old boxes keep working); a GitHub Actions workflow file |
| Permissions | None |
| Existing users | No behaviour change |
| Size | L — six independent pieces, each S–M |

## Open questions

- [ ] Error tracker for the API and boxes: the same Sentry org as the web apps?
- [ ] Log destination (Better Stack, Loki, CloudWatch, or files only for now)?
- [ ] Rate-limit store: `mysql` (already supported) or add Redis? The `redis` option imports a package that isn't installed — remove the option or add the dependency.
- [ ] Which SendGrid failures count as temporary (5xx / timeouts) vs permanent (4xx, bounce)?
- [ ] CI host: GitHub Actions on the existing repo?

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Pending | — | — | — |
