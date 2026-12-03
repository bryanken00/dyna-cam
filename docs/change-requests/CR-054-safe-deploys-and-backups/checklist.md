# CR-054 · Safe deploys with rollback — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered
- [x] BUG-041 fixed first (lock file, rsync, no development mode, no source maps) — same branch

## Build

### Deploys
- [x] `back/push.sh` + `back/scripts/release-remote.sh` (piped to the server over SSH): upload to `releases/<UTC time>-<commit>/` with `rsync -a --delete --link-dest=current`, link `shared/` (`.env`, `auth-keys/`, `public/`, `logs/`, `storage/`), `npm ci --omit=dev` there (or reuse the previous release's `node_modules` when `package-lock.json` is identical), optional migrations, switch `current` (atomic `mv -T`), reload pm2; `/health` within ~40 s or it switches straight back and fails
- [x] pm2 runs from the `current` link: `ecosystem.config.cjs` takes `PM2_CWD` (pm2 would otherwise store the real release folder and reload the same release forever) and `PM2_NAME` (the dev and prod APIs keep their names)
- [x] `back/push.sh --rollback`: `current` back to the release that ran before (`previous`), else the newest working one; failed deploys are marked `FAILED` and never a rollback target; reload + `/health`
- [x] Keep the last 5 releases (plus whatever `current` / `previous` point at)
- [x] As the deploy user: upload, `npm ci`, migrations and links run without `sudo`; only pm2 (root's daemon) and the one-time move of root-owned folders use it
- [x] The first deploy moves the old layout over by itself (shared items moved, links left for the running API, pm2 process re-created from `current/` once)
- [x] Same release folders for `front/push.sh` and `web-app/push.sh`: `dist` becomes a link to `current/dist`, so nginx's root stays the same; the old `dist/` becomes the first rollback target (its `.map` files deleted); `--rollback`; nginx `/assets/` falls back to `previous/dist` for open tabs (runbook §5)
- [x] Tested locally against a fake server folder (stand-ins for pm2, sudo, npm, curl and the GNU-only `mv -T` / `head -n -N` / `cp -al`): old layout, first start, reuse, migrate, rollback ×N, failed `/health`, pruning, static site layout + rollback

### Backward-compatible migrations
- [x] `backend-conventions` → schema-conventions **Rule 3** (and the SKILL.md rule list): a migration only adds (tables, nullable columns, indexes, ENUM values at the end); a drop or rename waits for a later release
- [x] `back/push.sh --migrate` prints that a rollback won't undo the migration; `--rollback` says so again

### Start-up guard
- [x] `server/src/utils/startupGuard.js` + `bin/www.js` (first start-up check): refuse to start when `APP_URL` is `https://` and `NODE_ENV !== "production"`, unless `ALLOW_NON_PRODUCTION=1`
- [x] Test for the guard (`tests/secret-rotation.test.js`)

### Key rotation
- [x] `utils/crypto/secretBox.js`: writes `v2:<keyId>:<iv>:<tag>:<ct>` (`keyId` = 8 hex of a hash of the key); reads `v2` by key id and `v1` with the current key, then the previous; keys from `DEVICE_SECRET_KEY` + `DEVICE_SECRET_KEY_PREVIOUS` (read only; refused if set but shorter than 32); `createSecretBox()` for explicit keys
- [x] `utils/crypto/reencrypt.js` + `scripts/reencrypt-secrets.js` (`npm run secrets:reencrypt [-- --dry-run]`): courts (camera 1 and 2, stream, Drive sign-in), recording sessions (players' streams), devices (live-view key), session videos (Drive upload address), companies (Xendit keys); one transaction per table with the rows locked; unreadable values counted and left alone (exit code 2); safe to re-run. Dry run against the local database: 2 values found, nothing written
- [x] Tests: v2 round trip, v1 read, rotation round trip, wrong key / tampered → null, re-encrypt (dry run writes nothing, second run changes nothing, unreadable kept), every listed column exists
- [x] Runbook §4 and §13: `DEVICE_SECRET_KEY` in DGSI's password manager; rotation steps; `back/.env.example`

### Logs
- [x] Runbook §3 installs `pm2-logrotate` on the API server (20 MB, 14 files, compressed; the API's own files already rotate daily, `LOG_RETENTION_DAYS`); runbook §7, `edge/README.md` and both box install guides set 20 MB × 10 (existing boxes: run once)

## Acceptance

- [ ] Rollback brings the previous version back within a minute, including after a migrating deploy — to try on the dev server
- [x] API refuses to start in development mode on an https `APP_URL` (test)
- [ ] After key rotation + re-encrypt: cameras, Drive and online payments work — to try on the dev server (the re-encrypt itself is tested)
- [ ] Logs rotate on the API server and a fresh box — after the install steps are run there

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes (685 tests; lint 0 errors)
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [x] `docs/cloud-deployment-runbook.md` §2, §3, §4, §5, §6, §7, §12, §13 updated (§13 says there is no database backup, by decision)
- [x] Changelog entry added (`ref: CR-054`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
