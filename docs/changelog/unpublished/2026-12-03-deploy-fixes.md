---
type: fixed
impact: patch
audience: internal
ref: BUG-041
---

Updates now install exactly the tested versions, leave no old files behind, always run the
server in its production settings, and no longer publish the website's source code.

## Dev notes

- back/: `push.sh` uploads `package-lock.json` (npm ci installs exactly it) and rsyncs into a fresh release folder (CR-054) — files removed from the repo no longer linger on the server.
- back/: `ecosystem.config.cjs` no longer sets `NODE_ENV` — `back/.env` decides. **Check every server's `.env` has `NODE_ENV=production`** (the dev server: `development` is allowed only with `ALLOW_NON_PRODUCTION=1` when its `APP_URL` is https, see CR-054). `npm run pm2:prod` is gone; `pm2:reload` passes `--update-env`.
- front/, web-app/: `push.sh` deletes `dist/**/*.map` before uploading; the first deploy with this version deletes the maps already on the server. `web-app/push.sh` names `web-app/.env`.
