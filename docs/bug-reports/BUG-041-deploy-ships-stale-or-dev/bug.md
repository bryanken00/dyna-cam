# BUG-041 · Deploys can ship stale dependencies, leftover files, development mode or source maps

> **Status:** Fixed (2026-12-03; to confirm on the dev server) · **Severity:** High · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI)
> **Fix checklist:** [fix.md](fix.md)
> **Source:** [system review 2026-12-03](../../system-review-2026-12-03.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) · **Related:** [CR-054](../../change-requests/CR-054-safe-deploys-and-backups/request.md) (the deploy redesign)

## Summary

The deploy scripts and pm2 file have four defects:

1. `back/push.sh --install` runs `npm ci` on the server without uploading `package-lock.json`. It
   either fails, or installs from whatever lock file the server had last, which may be the wrong
   versions.
2. `back/push.sh` uploads with `scp -r`, which never deletes files removed from the repo. Old
   routes, controllers and migrations stay on the server.
3. The API's pm2 file defaults to `NODE_ENV=development`, and the runbook's restart command
   (`npm run pm2:reload`) doesn't pass `--env production`. In development mode the CSRF check is
   relaxed, internal error messages are returned to clients, and a missing `DEVICE_SECRET_KEY`
   falls back to a non-secret key instead of refusing to start.
4. `front/push.sh` and `web-app/push.sh` upload `dist/` with its `.map` files. Vite builds
   `sourcemap: "hidden"` so the maps can go to Sentry and then be deleted, but nothing deletes
   them, so the full source is downloadable. `web-app/push.sh` also tells the user to set the
   server in `front/.env`.

## Where

- **Page / screen / endpoint:** deploy scripts: `back/push.sh`, `front/push.sh`, `web-app/push.sh`; `back/ecosystem.config.cjs`; `docs/cloud-deployment-runbook.md` §6 and §12
- **Account / role:** whoever deploys
- **Environment:** dev and production servers

## Steps to reproduce

1. Add a dependency in `back/`, commit, run `./push.sh --prod --install` → the server installs
   from its old `package-lock.json` (or `npm ci` fails on the mismatch).
2. Delete a file under `back/server/`, deploy → the file is still on the server.
3. On the server, `npm run pm2:reload`, then `pm2 env <id> | grep NODE_ENV`.
4. Deploy the player app, then request `https://<player app>/assets/<chunk>.js.map` → 200.

## Expected

The server installs exactly the committed lock file, holds exactly the committed files, always runs
`NODE_ENV=production`, and never serves source maps.

## Actual

As listed in the summary.

## Root cause

1. [back/push.sh:102-109](../../../back/push.sh#L102-L109): `database`, `scripts`, `server` and
   `package.json` are copied; `package-lock.json` isn't, then `npm ci --omit=dev` runs on the server.
2. [back/push.sh:102-105](../../../back/push.sh#L102-L105): `scp -r` copies over the old folders and
   never removes files.
3. [back/ecosystem.config.cjs:11-16](../../../back/ecosystem.config.cjs#L11-L16): the default `env`
   is `NODE_ENV: "development"`; only `--env production` picks `env_production`.
   [back/package.json](../../../back/package.json) `pm2:reload` is
   `sudo pm2 reload ecosystem.config.cjs` with no `--env`, and the runbook
   ([§6](../../cloud-deployment-runbook.md) "Restart the API after changing `.env`", §12 "Deploying an
   update") uses it. *Hypothesis:* that pm2 applies the default `env` block on such a reload;
   confirm with `pm2 env <id>` on the server after `npm run pm2:reload`. (`back/push.sh:118`
   reloads by name, which keeps the env the process was started with.) What development mode
   changes: [csrf.middleware.js:317-458](../../../back/server/src/middlewares/csrf.middleware.js#L317),
   [APIError.js:26](../../../back/server/src/utils/APIError.js#L26) (`isPublic` defaults to true),
   [secretBox.js:24-35](../../../back/server/src/utils/crypto/secretBox.js#L24-L35) (no refusal to
   start without `DEVICE_SECRET_KEY`).
4. [web-app/vite.config.js:94](../../../web-app/vite.config.js#L94) and
   [front/vite.config.js:94](../../../front/vite.config.js#L94) build hidden maps ("delete them before
   serving"); [web-app/push.sh:76](../../../web-app/push.sh#L76) and
   [front/push.sh:76](../../../front/push.sh#L76) `scp -r ./dist` with no delete step (a local build
   holds 63 and 96 `.map` files). [web-app/push.sh:32](../../../web-app/push.sh#L32) names `front/.env`.

## Resolution

Fixed 2026-12-03 on `fix/review-2026-12-03-deploy`, together with CR-054 (which replaced the
upload):

1. `back/push.sh` uploads `package-lock.json` with `package.json`; `npm ci --omit=dev` installs
   exactly it (or reuses the previous release's `node_modules` when the lock file is identical).
2. Each deploy is `rsync`ed into a fresh `releases/<time>-<commit>/` folder, so nothing removed
   from the repo survives; `.env`, `auth-keys/`, `public/`, `logs/`, `storage/` live in `shared/`.
3. `back/ecosystem.config.cjs` sets no `NODE_ENV` — `back/.env` decides — and the API refuses to
   start in any mode but production when `APP_URL` is `https://` (`utils/startupGuard.js`,
   `ALLOW_NON_PRODUCTION=1` for a dev server that needs it). `pm2:reload` passes `--update-env`;
   `pm2:prod` is gone.
4. `front/push.sh` and `web-app/push.sh` delete `dist/**/*.map` before uploading; the first
   release deploy deletes the maps left on the server. `web-app/push.sh` names `web-app/.env`.

Not checked on a real server yet (no access from here): the steps above on the dev server.
