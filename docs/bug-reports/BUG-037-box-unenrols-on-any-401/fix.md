# BUG-037 · Recorder box un-enrols itself on any 401 — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with a stub API that answers a device route with a bare `401` (no envelope)
- [ ] Root cause confirmed in bug.md

## Fix

- [ ] API: confirm the exact error code `deviceAuth.middleware.js` sends for a revoked or unknown token (e.g. `TOKEN_INVALID`), and that a revoked box always gets it inside the envelope
- [ ] `api.js`: call `onUnauthorized` only when the 401 carries our envelope **and** that code; any other 401 is a normal retryable `ApiError`
- [ ] `index.js`: a revocation counts only once it has repeated for ≥ 10 minutes (first sighting time kept in memory and in `DATA_DIR`, so a restart doesn't reset it); until then log a warning and keep recording on the cached config
- [ ] Heartbeat/status: report "API refuses this box's token" during the grace period so the Dashboard shows it
- [ ] Tests (`test/api.test.js`, `test/credentials.test.js`): bare 401 → no revocation; envelope 401 with another code → no revocation; the token-invalid code once → recording continues; repeated for 10 min → `revoked.json` written

## Check nothing else broke

- [ ] `npm run boxes:revoke -- <box>` in `back/` still revokes a real box (after the grace period)
- [ ] Searched for other `status === 401` handling in `edge/src` (Drive calls already map 401 to `DRIVE_SESSION_EXPIRED`; keep that)
- [ ] `docs/recorder-box-security.md` and `edge/CLAUDE.md` describe the new revocation rule

## Wrap-up

- [ ] `cd edge && npm run lint && npm test` passes
- [ ] `cd back && npm run lint && npm test` passes (if the API error code changed)
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-037`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
