---
type: security
impact: patch
audience: internal
ref: BUG-046
---

Private links (booking, game, TV board and invite links) are no longer written to the server's
logs or sent to the error-reporting service.

## Dev notes

- back/: `scrubUrl()` (`server/src/utils/redact.js`) is used for every logged URL (production
  error log, error handler, bot blocks, CSRF failures, dev logger): no query string, and on
  `/api/v1/public|player|pair|app|webhooks|auth/google|oauth` every token segment becomes `:token`.
  `redactSecrets` also drops any field whose name contains `key` or `verifier`.
- front/, web-app/: Sentry scrubs page and request URLs, transaction names, spans, breadcrumbs,
  error text and Session Replay records (`src/config/sentryScrub.js`, the same file in both).
- Tests: `back/tests/redact-urls.test.js`.
