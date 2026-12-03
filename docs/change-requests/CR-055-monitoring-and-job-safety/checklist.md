# CR-055 · Error monitoring, searchable logs and safe background jobs — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered
- [x] BUG-046's `scrubUrl` / `redact` changes landed (used by every piece below) — BUG-046 Fixed (Phase 3)

## Build

### Error alerts (no Sentry)
- [x] `back/`: one `utils/errorAlerts.js` that sends an API 5xx or a job failure to the existing Discord webhook (`lib/discord/webhook.js`, `ALERT_DISCORD_WEBHOOK_URL`), with `scrubUrl` / `redact` applied, the request ID, and at most one alert per error kind per 10 minutes — also masks stream URLs, tokens, emails; global cap 20 per window; "N more like this" count
- [x] Call it from the global error handler (`config/express.js`) and each job's `.catch` — jobs through `jobRunner.js`; crashes alert before exit (`bin/www.js`)
- [x] `edge/`: the box reports serious errors through an API `POST /device/errors` (masked with the box's helpers, rate-limited); the API logs it and raises the same Discord alert — no new box dependency — `edge/src/errorReport.js` via `log.js`'s error sink; API `controllers/v1/device/errors.controller.js` (60 an hour per box)

### Logs
- [x] `back/server/config/logger.js`: JSON format in production (keep the coloured printf in development) — JSON lines in the files too
- [x] A request-scoped logger (AsyncLocalStorage) adds `requestId`, `companyId`, `accountId` / `playerId` to every line logged during a request — `utils/requestContext.js` (also `platformAdminId`, `venueId`/`deviceId`; jobs log `job`)
- [x] Replace `morgan("dev")` in production with a one-line JSON access log through the same logger, URL via `scrubUrl` — `middlewares/accessLog.middleware.js`

### Jobs
- [x] Shared helper `utils/jobRunner.js`: skip a run if the previous one in this process hasn't finished; take `GET_LOCK('<job>', 0)` on a dedicated connection and skip if another process holds it; `RELEASE_LOCK` in `finally` — lock name tied to the database
- [x] Use it in `jobs/bookingMaintenance.js`, `driveJobs.js`, `venueAlerts.js`, `clipMaintenance.js`, `driveCleanup.js`, `driveEmails.js` — the last two as jobs `driveCleanup` / `driveEmails` in `driveJobs.js`
- [x] Record each job's last start / success / error (table via a new migration, or in-memory per process if only one process — decide) — `job_runs` table, migration 060 (see request.md Revisions)
- [x] `/health`: include `jobs: { <name>: { lastSuccessAt, ok } }`; `degraded` (503) when a job's last success is older than 5× its interval — with the same grace after a restart

### Rate limits
- [x] Remove the unused `redis` option from `utils/rateLimiterService.js`
- [x] Production `.env.example` and runbook: `RATE_LIMIT_STORE=mysql` — `rate_limits` table in migration 060

### Booking emails
- [x] `utils/bookingEmails.js`: on a temporary send failure (provider 5xx / timeout), release the `…SentAt` claim and record a retry count; the minute job retries up to N times with backoff; permanent failures keep the claim (today's behaviour) — `emailRetry*` columns, backoff 1/5/15/30/60 min, 5 retries

### CI
- [x] `.github/workflows/ci.yml`: `back` lint + tests against a MySQL service container; `edge` lint + tests; `front` and `web-app` lint + build — checked locally (not yet run on GitHub)
- [x] Dependabot (or Renovate) for the five `package.json`s — `.github/dependabot.yml` (app: security updates only)

### Tests
- [x] API test: two job runners on one lock — only one runs — `tests/job-runner.test.js`
- [x] API test: `/health` reports a stale job as degraded — `tests/job-runner.test.js`
- [x] API test: a temporary send failure is retried; a permanent one isn't — `tests/booking-email-retry.test.js`

## Acceptance

- [x] A deliberate API error and a box error reach Discord and the log file, with no tokens in them; a burst sends one alert — 2026-12-03 locally, Discord as a stand-in server: a 5xx and a box report (real `edge` reporter) each sent one scrubbed alert and a log line; tokens, `Authorization`, stream key, camera password and email absent; 30 identical errors → 1 alert, the next one "12 more like this"; the 4th quick box report → 429. Real Discord channel: check once on the server
- [x] A request can be found by its request ID; a company's errors by `companyId` — 2026-12-03: `X-Request-Id` found by grep in the JSON log; a signed-in 5xx's error and access lines carry `companyId` / `accountId`, and box errors too
- [x] Two API processes: each job runs once per interval — 2026-12-03: first run found each job ran once **per process** (fixed, see request.md Revisions); after the fix, 3 processes over 2.5 min: `driveEmails` / `driveCleanup` 5 runs each (30 s), `bookingMaintenance` / `venueAlerts` once a minute
- [ ] A stopped job turns `/health` degraded and the uptime monitor alerts — `/health` part verified 2026-12-03 (a stale `bookingMaintenance` → 503 `degraded`, back to 200 when restored); the uptime monitor is set up on the server, check it there
- [x] A booking email failed by a brief outage is sent later; a bad address isn't retried every minute — 2026-12-03 by `tests/booking-email-retry.test.js` (3/3: a 503 then a 429 sent on a later try, once; a 400 kept and never retried; given up after 5); not tried live against SendGrid
- [ ] A failing push is marked failed in CI — the workflow has no `continue-on-error` / `|| true`, so a failing step fails the run; the actual GitHub run can't be seen from here (`gh` not signed in) — check the Actions tab

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes — rerun 2026-12-03 after the acceptance fixes: 769/769, 12 older warnings
- [x] `cd edge && npm run lint && npm test` passes
- [x] API test: `POST /device/errors` is accepted only from an enrolled box and is rate-limited — `tests/device-errors.test.js`
- [x] Migration applied, or noted as pending for deploy — 060 pending for deploy: `./push.sh --prod --migrate`
- [x] Runbook (`docs/cloud-deployment-runbook.md`) updated: Discord alert webhook, log format, `RATE_LIMIT_STORE`, uptime monitor — §4 rows, go-live item, §15 Monitoring
- [x] Changelog entry added (`ref: CR-055`) — `docs/changelog/unpublished/2026-12-03-monitoring-job-safety.md`
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
