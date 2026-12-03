# BUG-041 · Deploys can ship stale dependencies, leftover files, development mode or source maps — Fix checklist

> Bug: [bug.md](bug.md) · The bigger redesign (release folders, rollback, backups) is [CR-054](../../change-requests/CR-054-safe-deploys-and-backups/request.md); this bug is the minimal fix.

## Confirm

- [ ] Checked on the dev server: lock file on the server vs local, a deleted file still present, `pm2 env <id> | grep NODE_ENV` after `npm run pm2:reload`, a `.map` URL answering 200
- [ ] Root cause item 3 confirmed or corrected in bug.md (no longer "Hypothesis")

## Fix

- [ ] `back/push.sh`: upload `package-lock.json` with `package.json`
- [ ] `back/push.sh`: upload `database/`, `scripts/`, `server/` with `rsync -a --delete` (excluding `public/uploads`, `.env`, `auth-keys`, logs), not `scp -r`
- [ ] `back/ecosystem.config.cjs`: default `env` is `NODE_ENV: "production"`; local development uses `npm run dev`, not pm2
- [ ] `back/package.json`: `pm2:reload` passes `--env production --update-env`; runbook §6 and §12 match
- [ ] `front/push.sh` and `web-app/push.sh`: after the build (and any Sentry upload), `find dist -name '*.map' -delete` before uploading; upload with `rsync -a` so old hashed chunks stay for open tabs
- [ ] `web-app/push.sh:32`: message says `web-app/.env`
- [ ] Remove any `.map` files already on the servers

## Check nothing else broke

- [ ] A deploy to dev with `--install --migrate` runs end to end and the API answers `/health`
- [ ] Uploaded files (`public/uploads`), `.env` and `auth-keys/` survive an rsync deploy
- [ ] Sentry still symbolicates (maps uploaded before deletion, if Sentry upload is set up)

## Wrap-up

- [ ] `cd back && npm run lint` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-041`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
