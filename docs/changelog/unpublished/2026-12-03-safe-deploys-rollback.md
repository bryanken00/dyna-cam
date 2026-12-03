---
type: security
impact: patch
audience: internal
ref: CR-054
---

A bad update to the website, the player app or the server can now be undone in under a minute,
the server refuses to start with unsafe test settings, and the master encryption key can be
replaced without losing any saved camera, Google Drive or payment connection.

## Dev notes

- back/, front/, web-app/: `push.sh` deploys into `releases/<time>-<commit>/` with a `current` link (and `previous`); `./push.sh --dev|--prod --rollback` switches back. The API deploy checks `/health` and switches back by itself if it fails. 5 releases are kept. Needs `rsync` on the server and the deploying machine. **The first deploy moves each server to the new layout by itself** (API: `.env`, `auth-keys/`, `public/`, `logs/`, `storage/` → `shared/`; the pm2 process is re-created from `current/`, a few seconds offline once; sites: `dist` becomes a link, nginx unchanged). Optional nginx `/assets/` fallback for open tabs: runbook §5. Afterwards the old code in the API folder can be deleted.
- back/: migrations must be backward compatible from now on (rollback never undoes them) — `backend-conventions` → schema-conventions Rule 3. There are no database backups (owner's decision, 2026-12-03; runbook §13).
- back/: the API refuses to start when `APP_URL` is `https://` and `NODE_ENV` isn't `production`, unless `ALLOW_NON_PRODUCTION=1` (new, optional — set it on a dev server that runs development mode on https).
- back/: stored secrets are now `v2:<keyId>:…`; `v1` values stay readable. New optional `DEVICE_SECRET_KEY_PREVIOUS` and `npm run secrets:reencrypt [-- --dry-run]` for rotating `DEVICE_SECRET_KEY` (runbook §13). Rolling back to a release from **before** this one would leave secrets saved after it unreadable — don't (the first rollback target is this release anyway). Put `DEVICE_SECRET_KEY` in DGSI's password manager.
- back/, edge/: install steps set up `pm2-logrotate` (runbook §3 and §7, `edge/README.md`, both box install guides). Existing servers and boxes: run the `pm2 install pm2-logrotate` / `pm2 set …` lines once. No recorder box code change.
