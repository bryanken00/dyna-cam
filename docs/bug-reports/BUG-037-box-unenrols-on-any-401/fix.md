# BUG-037 · Recorder box un-enrols itself on any 401 — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced with a stub API that answers a device route with a bare `401` (no envelope) — `test/api.test.js` (old code called `onUnauthorized`)
- [x] Root cause confirmed in bug.md

## Fix

- [x] API: `deviceAuth.middleware.js` already sends `{ success: false, code: "TOKEN_INVALID" }` with every 401 (missing header and unknown/revoked token) — no API change
- [x] `api.js`: `onUnauthorized` only when the 401 carries our envelope **and** `TOKEN_INVALID` (`isTokenRefusal`); any other 401 is a normal retryable `ApiError`; `onAuthorized` after every answer the token got through
- [x] `credentials.js` `RevocationWatch` + `index.js`: a revocation counts only once refusals have lasted ≥ 10 minutes with nothing accepted in between (first refusal kept in `DATA_DIR/token-refused.json`, so a restart doesn't reset it; a refusal after a quiet spell > 10 min starts a new count); until then it logs a warning once a minute and keeps recording on the cached config
- [x] Heartbeat/status: not possible — while the token is refused the heartbeat is refused too, so the API can't show it; the box's own log says "the API refuses this box's token — still recording …" instead
- [x] Tests (`test/api.test.js`, `test/credentials.test.js`): bare 401 → no revocation; envelope 401 with another code → no revocation; one refusal → not revoked; refused for 10 min → revoked; an accepted request resets; the count survives a restart; a stale refusal starts over; `markRevoked` clears the record

## Check nothing else broke

- [ ] `npm run boxes:revoke -- <box>` in `back/` still revokes a real box (after the grace period) — to try on a real box
- [x] Searched for other `status === 401` handling in `edge/src`: Drive calls still map Google's 401 to `DRIVE_SESSION_EXPIRED`; the job loop's slow 401 retry is unchanged (its message now says "the API refuses this box's token")
- [x] `docs/recorder-box-security.md`, `edge/README.md` and the `edge-conventions` skill describe the new revocation rule

## Wrap-up

- [x] `cd edge && npm run lint && npm test` passes
- [x] `cd back && npm run lint && npm test` — not needed: the API error code didn't change
- [x] The steps in bug.md no longer reproduce
- [x] Changelog: the box features are unreleased, so a Dev-notes line in `2026-11-17-recorder-boxes-env.md` (PLAN-002) instead of a `fixed` entry
- [x] `bug.md` status set to `Fixed`, Resolution filled
