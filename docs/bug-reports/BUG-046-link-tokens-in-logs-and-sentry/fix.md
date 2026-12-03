# BUG-046 · Link tokens end up in server logs and in Sentry — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced: a failed request with a manage token appears in the error log
- [ ] Root cause confirmed and written in bug.md

## Fix

- [ ] `back/server/src/utils/redact.js`: add `scrubUrl(url)` — drops the query string and replaces the token segment after known prefixes (`/public/bookings/`, `/public/sessions/`, `/public/book/`, `/public/board/`, `/public/courts/`, `/public/clips/`, `/public/open-play/`, `/public/stream-setup/`, `/player/tournaments/…/invite`, `/oauth/google/callback`, `/auth/google/callback`, `/public/uploads` signatures) with `:token`
- [ ] Use `scrubUrl` in the production morgan format and both `url:` fields of the error handler
- [ ] `redact`: also drop fields containing `key` (`enrollKey`, `webhookKey`, …) and `verifier`
- [ ] `front/src/config/sentry.js` and `web-app/src/config/sentry.js`: one shared scrub for credential routes (`/booking/`, `/session/`, `/clip/`, `/board/`, `/team-invite/`, `/open-play/`, `/book/`, `/stream/`) used in `beforeSend`, `beforeSendTransaction` and `beforeBreadcrumb` (URLs of XHR breadcrumbs too); use parameterised route names for transactions

## Check nothing else broke

- [ ] Error logs still carry `requestId`, method and status (enough to debug)
- [ ] Audit trail metadata still redacted as before (BUG-001)
- [ ] Searched for other places that log `req.url` / `originalUrl` (`grep -rn "originalUrl\|req.url" back/server`)

## Tests

- [ ] API unit test: `scrubUrl` for each prefix, and `redact` dropping `enrollKey` / `verifier`

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] Changelog entry added (`type: security`, `ref: BUG-046`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
