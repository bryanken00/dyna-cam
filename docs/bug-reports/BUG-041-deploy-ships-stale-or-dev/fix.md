# BUG-041 · Deploys can ship stale dependencies, leftover files, development mode or source maps — Fix checklist

> Bug: [bug.md](bug.md) · Built together with [CR-054](../../change-requests/CR-054-safe-deploys-and-backups/request.md) (release folders, rollback), which replaces the upload this bug fixes.

## Confirm

- [ ] Checked on the dev server: lock file on the server vs local, a deleted file still present, `pm2 env <id> | grep NODE_ENV` after `npm run pm2:reload`, a `.map` URL answering 200 — not possible from here (no server access); items 1, 2 and 4 are plain from the scripts
- [x] Root cause item 3: left as a hypothesis in bug.md — the fix no longer depends on it (pm2 sets no `NODE_ENV` at all, and the API refuses development mode on an https `APP_URL`)

## Fix

- [x] `back/push.sh`: uploads `package-lock.json` (and `ecosystem.config.cjs`) with `package.json`; `npm ci --omit=dev` installs exactly it (or the previous release's `node_modules` is reused when the lock file is byte-identical; `--install` forces `npm ci`)
- [x] `back/push.sh`: `rsync -a --delete` of `database/`, `scripts/`, `server/` and the package files into a **fresh release folder** (CR-054) — nothing left over; `.env`, `auth-keys/`, `public/` (uploads), `logs/`, `storage/` live in `shared/` and are linked in, never uploaded
- [x] `back/ecosystem.config.cjs`: **no `NODE_ENV` at all** instead of a production default — `back/.env` decides (a production `.env` says `production`; the dev server's may say `development`, which a production default in pm2 would silently override, turning off its payment sandbox). The start-up guard (CR-054) refuses development mode on an https `APP_URL` unless `ALLOW_NON_PRODUCTION=1`. Local development uses `npm run dev`
- [x] `back/package.json`: `pm2:reload` is `pm2 reload ecosystem.config.cjs --update-env`; `pm2:prod` removed (same as `pm2:start` now); runbook §5, §6 and §12 rewritten for `push.sh`
- [x] `front/push.sh` and `web-app/push.sh`: `find dist -name '*.map' -delete` after the build, before uploading (no Sentry upload exists — CR-055 chose log files + Discord); upload with `rsync -a` into a release folder; open tabs get their old chunks from the previous release through the runbook's nginx `/assets/` fallback
- [x] `web-app/push.sh`: message says `web-app/.env`
- [x] `.map` files already on the servers: the first release deploy moves the old `dist/` into `releases/…-legacy/` and deletes its `.map` files

## Check nothing else broke

- [ ] A deploy to dev with `--migrate` runs end to end and the API answers `/health` — to try on the dev server. The server-side scripts were run locally against a fake server folder with stand-ins for pm2/sudo/npm/curl: old layout moved, first start, reuse of `node_modules`, migrate, rollback, a failed `/health` switching back, pruning
- [ ] Uploaded files (`public/uploads`), `.env` and `auth-keys/` survive a deploy — moved to `shared/` and linked (checked in the local run); to confirm on the dev server
- [x] Sentry symbolication: not applicable — no source maps are uploaded anywhere (CR-055: no Sentry)

## Wrap-up

- [x] `cd back && npm run lint` passes (0 errors; the 11 warnings were there before)
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce — on the dev server after the first release deploy
- [x] Changelog entry added (`type: fixed`, `ref: BUG-041`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
