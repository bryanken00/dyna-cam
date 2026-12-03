# BUG-046 · Link tokens end up in server logs and in Sentry — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced: a failed request with a manage token appears in the error log — confirmed from the code: the production 4xx/5xx line and the error handler logged `req.originalUrl` as is
- [x] Root cause confirmed and written in bug.md

## Fix

- [x] `back/server/src/utils/redact.js`: add `scrubUrl(url)` — drops the query string and replaces the token segment after known prefixes (`/public/bookings/`, `/public/sessions/`, `/public/book/`, `/public/board/`, `/public/courts/`, `/public/clips/`, `/public/open-play/`, `/public/stream-setup/`, `/player/tournaments/…/invite`, `/oauth/google/callback`, `/auth/google/callback`, `/public/uploads` signatures) with `:token` — one rule for the link route families instead of a prefix list, so new link routes are covered
- [x] Use `scrubUrl` in the production morgan format and both `url:` fields of the error handler — and in the bot-block, CSRF and dev-logger lines
- [x] `redact`: also drop fields containing `key` (`enrollKey`, `webhookKey`, …) and `verifier`
- [x] `front/src/config/sentry.js` and `web-app/src/config/sentry.js`: one shared scrub for credential routes (`/booking/`, `/session/`, `/clip/`, `/board/`, `/team-invite/`, `/open-play/`, `/book/`, `/stream/`) used in `beforeSend`, `beforeSendTransaction` and `beforeBreadcrumb` (URLs of XHR breadcrumbs too); use parameterised route names for transactions — transaction names are the scrubbed path (`/booking/:token`) rather than router route names

## Check nothing else broke

- [x] Error logs still carry `requestId`, method and status (enough to debug)
- [x] Audit trail metadata still redacted as before (BUG-001) — same `redactSecrets`, now dropping …key / verifier too
- [x] Searched for other places that log `req.url` / `originalUrl` (`grep -rn "originalUrl\|req.url" back/server`)

## Tests

- [x] API unit test: `scrubUrl` for each prefix, and `redact` dropping `enrollKey` / `verifier`

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [x] Changelog entry added (`type: security`, `ref: BUG-046`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
