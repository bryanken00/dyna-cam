# PLAN-011 · Windows installer for the standalone edition

> **Status:** In progress · **Created:** 2026-12-01 · **Owner:** bryanken00 · **Checklist:** [checklist.md](checklist.md)
> **Related:** [CR-053](../../change-requests/CR-053-standalone-court-qr/request.md) (the standalone edition, branch `standalone`), [standalone-local-setup.md](../../standalone-local-setup.md) (today's manual setup)

## Goal

One `DGSports-Standalone-Setup-<version>.exe` that installs the standalone edition on a venue's
Windows PC: the API with the Admin website and player pages, and the recorder box, both running
as Windows services that start with the PC. The person installing answers a few questions
(database login, company and Owner, the PC's LAN address) and gets a working Admin at
`http://<pc>:4021/admin`. MySQL is installed and set up separately, by hand.

## Context

Today a standalone install is a developer task ([standalone-local-setup.md](../../standalone-local-setup.md)):
clone the repo, install Node and ffmpeg, write `back/.env` and `edge/.env`, run
`npm run db:setup`, run `front/` and both servers in terminals (`run.sh`) or under pm2.

What each part needs to run on Windows:

- **`back/`** (Node ≥ 22.12): `server/`, `scripts/` (setup, keys, migrations), `database/`, and
  production `node_modules`, of which two are native: `argon2` (ships a `win32-x64` prebuild)
  and `sharp` (its `@img/sharp-win32-x64` optional package). No build step today
  (`npm start` = `node server/bin/www.js`); this plan's "dist-server" is a staged copy.
  The Express app ([config/express.js](../../../back/server/config/express.js)) serves only
  `/public/uploads` and the API; CSP is off, so it can also serve the website.
- **`front/`**: `vite build` → `front/dist`, static files. The axios instance has no base URL
  (same origin), so served by `back/` the website reaches `/api/v1` with no proxy.
- **`edge/`**: plain Node (≥ 20.12) with **no dependencies**, plus `ffmpeg`/`ffprobe`
  (`FFMPEG_PATH`, `FFPROBE_PATH`). Standalone: no `ENROLL_KEY`/`VENUE_ID`; it reads
  `../back/.box-enroll-key` (CR-053).
- **Database**: MySQL 8, installed by hand (decided 2026-12-01). `npm run db:setup` applies
  migrations and makes the company, Owner, venue and the box key file (CR-053).

## Approach

### Built on macOS, one script

`installer/windows/build.sh` (new top-level `installer/` folder; not one of the app parts) builds
everything into `installer/windows/stage/` and compiles the `.exe` with NSIS (`makensis`, from
Homebrew), so no Windows machine is needed to build:

1. **front**: `npm ci && npm run build` → copy `front/dist` to `stage/app/back/web/`.
2. **back ("dist-server")**: copy `server/`, `scripts/`, `database/`, `package.json`,
   `package-lock.json`, `.env.example` to `stage/app/back/`, then
   `npm ci --omit=dev --os=win32 --cpu=x64` there (Windows native packages). The script fails if
   `argon2`'s `win32-x64` prebuild or `@img/sharp-win32-x64` is missing.
3. **edge**: copy `src/`, `package.json`, `.env.example` to `stage/app/edge/` (nothing to install).
4. **Runtimes**, downloaded once into `installer/windows/cache/` and checked against pinned
   SHA-256 sums: Node 22 LTS `win-x64` zip (`node.exe` only), an ffmpeg 7 `win64` GPL build
   (`ffmpeg.exe`, `ffprobe.exe` — GPL because the box encodes clips and stacked streams with
   libx264), and WinSW 2.12 (`WinSW-x64.exe`, the service wrapper, MIT).
5. **Tools**: `installer/windows/configure.mjs` → `stage/app/tools/`.
6. `makensis installer.nsi` → `installer/windows/out/DGSports-Standalone-Setup-<version>.exe`
   (version from `back/package.json`).

`stage/`, `cache/` and `out/` are git-ignored.

### What it installs (default `C:\DGSports`, a writable folder — not Program Files)

```
C:\DGSports\
  node\node.exe
  ffmpeg\ffmpeg.exe, ffprobe.exe
  back\   server, scripts, database, node_modules, web\ (the website), .env, auth-keys\,
          .box-enroll-key, public\uploads\, logs\
  edge\   src, .env, data\
  services\ DGSports-API.exe/.xml, DGSports-Recorder.exe/.xml (WinSW), their logs
  tools\configure.mjs
```

### `back/` serves the website (code change, standalone branch)

When `WEB_DIST` is set (the installer sets `WEB_DIST=./web`) and the folder exists,
[config/express.js](../../../back/server/config/express.js) serves it with `express.static`
(long cache for hashed `assets/`, no cache for `index.html`) and answers any other `GET` that
isn't `/api/*` or `/public/*` with `index.html` (the React router's paths: `/admin/...`,
`/court/:qrToken`, `/session/:shareToken`, …). API 404s are unchanged. Unset → as today, so
development and tests don't change. One port, 4021, for the website, the API and the QR links
(`APP_URL=http://<LAN IP>:4021`).

### The installer (NSIS, Modern UI)

Pages, in order:

1. Welcome, licence (the app's terms + ffmpeg's GPL notice), install folder.
2. **Database** — host (default `127.0.0.1`), port (`3306`), user, password, database name
   (`dgsports`). MySQL must already be installed and that user able to create the database.
3. **This PC** — its LAN IP (pre-filled with the first private IPv4; must be fixed in the
   router), shown as the address the QR signs will use.
4. **Company and Owner** — company name, venue name (optional), Owner email, Owner password
   (twice). Same rules as setup (8+ characters, not a common password).
5. **Google Drive** (optional, can be filled in later in `back\.env`) — client ID and secret.

Then it copies the files and runs `node tools\configure.mjs <answers.json>` (the answers file is
written to the install folder's private temp, read once and deleted), which:

- writes `back\.env` from `.env.example` with the answers and standalone values (`NODE_ENV=production`,
  `PORT=4021`, `APP_URL`/`FRONTEND_URL`/`ALLOWED_ORIGINS` from the IP, `WEB_DIST=./web`,
  `GOOGLE_REDIRECT_URI=http://localhost:4021/...`, fresh random `CSRF_SECRET`, `LOG_SALT`,
  `UPLOAD_URL_SECRET`, `DEVICE_SECRET_KEY`, …) and `edge\.env` (`API_URL=http://127.0.0.1:4021`,
  `FFMPEG_PATH`/`FFPROBE_PATH` to the bundled ffmpeg, `ENROLL_KEY`/`VENUE_ID` empty) — **an
  existing `.env` is kept** (upgrade), only missing keys are added;
- makes the JWT keys (`scripts/generate-keys.js`) if missing;
- runs `scripts/setup-database.js` (migrations, company, Owner, venue, box key file) and fails
  the install with its message if MySQL can't be reached or refuses;
- never prints a password, secret or key.

Then it installs and starts the two services (WinSW: automatic start, restart on failure after
5 s / 30 s, logs rotated in `services\`): **DGSports API** (`node server\bin\www.js` in `back\`)
and **DGSports Recorder** (`node src\index.js` in `edge\`, depends on the API service). It adds
Windows Firewall rules for TCP 4021 (website/API) and 8090 (live view) on private networks, and
Start-menu + desktop shortcuts **DGSports Admin** → `http://localhost:4021/admin`.

**Upgrade** (run a newer `.exe`): stops both services, replaces the code (`node`, `ffmpeg`,
`back` code and `web`, `edge\src`), keeps `.env`, keys, uploads, `edge\data` and logs, re-runs
`configure.mjs` (adds new `.env` keys, applies migrations), starts the services. The questions
are skipped when `back\.env` exists.

**Uninstall**: stops and removes both services and the firewall rules, removes the code; asks
whether to also delete settings and data (`.env`, keys, uploads, recordings). The MySQL database
is never touched.

### Alternatives considered

- **One single `.exe` (Node SEA / pkg)**: can't embed `argon2`/`sharp`'s native `.node` files or
  the migrations cleanly, and still needs ffmpeg beside it. A folder install is simpler and easy
  to patch.
- **Bundle MySQL/MariaDB**: rejected by the requester — MySQL is set up by hand.
- **Electron app / launcher `.bat`**: rejected — services keep recording when nobody is logged in
  and restart after a reboot.
- **pm2 on Windows**: needs a logged-in user or extra service tooling; WinSW is one small exe per
  service with restart and log rotation built in.
- **Inno Setup**: Windows-only compiler (Wine on macOS); NSIS's `makensis` runs natively on macOS.

## Affected areas

| Area | Files | Change |
| --- | --- | --- |
| Build | `installer/windows/build.sh`, `installer.nsi`, `configure.mjs`, `winsw/*.xml`, `SHA256SUMS`, `README.md`, `.gitignore` | New. |
| API | `back/server/config/express.js` | Serve `WEB_DIST` + SPA fallback when set. |
| API | `back/server/src/middlewares/csrf.middleware.js` | Production + `COOKIE_SECURE=false` → the CSRF cookie isn't `Secure` / `__Host-` (plain-HTTP LAN install; staff couldn't sign in otherwise). |
| UI | `front/src/utils/upload.js` | `VITE_API_URL=""` → same-origin upload links (was `http://localhost:4021`, wrong on phones). |
| API tests | `back/tests/web-dist.test.js` | New: the website and its deep links are served, `/api` 404 unchanged, unset → off. |
| Config | `back/.env.example` | `WEB_DIST` documented. |
| Docs | `docs/standalone-local-setup.md`, `installer/windows/README.md` | "Install with the .exe" path; build instructions. |
| Database | — | None (setup already handles it). |
| Permissions | — | None. |

## Out of scope

- Installing MySQL (manual, by decision).
- Code signing the `.exe` (Windows SmartScreen will warn "unknown publisher" until it's signed —
  see Open questions).
- Auto-update; HTTPS for the website or live view; macOS or Linux installers.
- `app/` and `web-app/` (not in the standalone edition).

## Risks

- **Can't run Windows here**: the `.exe` is built and its contents checked on macOS, and
  `configure.mjs` is unit-tested, but the real install, services and firewall must be tried on a
  Windows 10/11 PC (a checklist item for the requester).
- **Native modules for the wrong platform**: the build checks the `win32-x64` binaries are
  present and that the Node version matches `back/`'s `engines`.
- **Antivirus / SmartScreen** may flag an unsigned installer and WinSW: documented; signing is an
  open question.
- **Changed LAN IP** breaks printed QR signs (already true today): the IP page says to reserve it.
- **ffmpeg's GPL**: the installer shows its licence and ships the matching source link in
  `ffmpeg\LICENSE.txt`.
- **Secrets on disk**: `.env`, keys and `.box-enroll-key` are readable by the services' account
  (LocalSystem) and administrators only; the installer sets those ACLs.

## Open questions

- [ ] Code signing: is there (or will there be) a code-signing certificate for DGSports?
- [ ] Windows version: Windows 10 22H2 / 11 x64 assumed — any older PCs at venues?

## Revisions

- 2026-12-01: Created. Decisions from bryanken00: Windows `.exe`; MySQL is set up by hand
  (installer only asks for its login); API and recorder run as auto-start services.
- 2026-12-01: Found while building — (1) production marks the CSRF cookie `Secure` with a
  `__Host-` name, which browsers drop over plain HTTP, so staff couldn't sign in on a LAN install:
  `COOKIE_SECURE=false` now turns that off in production (the installer sets it); (2) upload links
  fell back to `http://localhost:4021` with an empty `VITE_API_URL`: an explicit empty value now
  means same-origin. The installer passes its answers to `configure.mjs` in `DGS_*` environment
  variables (no answers file, no JSON escaping), and opens the firewall on all profiles. Pinned:
  Node 22.23.5, ffmpeg 9.1 (gyan.dev essentials), WinSW 2.12.0.
- 2026-12-02: The installed edition uses **`.env.standalone`** (CR-053's per-part settings file)
  instead of `.env`: `configure.mjs` writes `back\.env.standalone` / `edge\.env.standalone` from the
  committed `.env.example.standalone` templates and runs the back scripts with
  `DOTENV_CONFIG_PATH=.env.standalone`; both services (and `update-ip.mjs`) run with it; an
  existing install's `.env` is renamed to `.env.standalone` on update, settings kept.
- 2026-12-02: bryanken00: *"the exe is blocked by windows, unknown publisher"* → **code signing**:
  optional `sign.sh` (jsign) signs `DGSports.exe`, the uninstaller (`!uninstfinalize`) and the setup
  `.exe`, from a git-ignored `installer/windows/sign.env` (`.pfx`, USB token or a cloud signing
  service; `sign.env.example`) or `SIGN_*` variables; timestamped (DigiCert TSA). Without it the
  build stays unsigned with a warning. Buying the certificate is the open step.
