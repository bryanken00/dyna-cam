# CR-054 · Safe deploys with rollback — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered
- [ ] BUG-041 fixed first (lock file, rsync, production default, no source maps)

## Build

### Deploys
- [ ] `back/push.sh`: upload to `releases/<commit>/` with `rsync -a`, `npm ci --omit=dev` there, link shared `.env`, `auth-keys/`, `public/uploads/`, logs; switch `current` symlink; `pm2 reload --env production --update-env`
- [ ] `back/push.sh --rollback`: point `current` at the previous release and reload
- [ ] Keep the last N releases, delete older ones
- [ ] Run as a deploy user, not `sudo` for everything (only the pm2 reload if needed)
- [ ] Same release-folder approach for `front/push.sh` and `web-app/push.sh` (nginx root → `current/dist`)

### Backward-compatible migrations
- [ ] `backend-conventions` migrations reference: a migration only adds (tables, nullable columns, indexes, ENUM values at the end); a drop or rename waits until the release after the code stops using it
- [ ] `back/push.sh --migrate` prints a reminder that rollback won't undo the migration

### Start-up guard
- [ ] `back/server/bin/www.js` (or config): refuse to start when `APP_URL` is `https://` and `NODE_ENV !== "production"`, unless `ALLOW_NON_PRODUCTION=1`
- [ ] Test for the guard

### Key rotation
- [ ] `utils/crypto/secretBox.js`: write `v2:<keyId>:<iv>:<tag>:<ct>`; read `v1:` with the current key and `v2:` by key id; keys from `DEVICE_SECRET_KEY` (current) + `DEVICE_SECRET_KEY_PREVIOUS` (read-only)
- [ ] `back/scripts/reencrypt-secrets.js`: re-encrypt every encrypted column (cameras, court Drive tokens, company Xendit keys, player stream keys) with the current key, in a transaction per table
- [ ] Tests: v1 and v2 read, rotation round-trip, wrong key fails clearly
- [ ] Runbook: `DEVICE_SECRET_KEY` stored in DGSI's password manager; rotation steps

### Logs
- [ ] Runbook §3 and the recorder box install docs/scripts install and configure `pm2-logrotate` (size and retention)

## Acceptance

- [ ] Rollback brings the previous version back within a minute, including after a migrating deploy
- [ ] API refuses to start in development mode on an https `APP_URL`
- [ ] After key rotation + re-encrypt: cameras, Drive and online payments work
- [ ] Logs rotate on the API server and a fresh box

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] `docs/cloud-deployment-runbook.md` §3, §5, §12, §13 updated (§13 says there is no database backup, by decision)
- [ ] Changelog entry added (`ref: CR-054`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
