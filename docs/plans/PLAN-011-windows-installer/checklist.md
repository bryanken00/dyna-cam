# PLAN-011 · Windows installer for the standalone edition — Checklist

> Tick items as they land. Plan: [plan.md](plan.md) · Branch: `standalone`

## API

- [x] `back/server/config/express.js`: serve `WEB_DIST` (static, `index.html` no-cache, `assets/` long cache) + SPA fallback for `GET` outside `/api` and `/public`, only when `WEB_DIST` is set and exists
- [x] `back/tests/web-dist.test.js`: `/` and `/admin/...`, `/court/x` get `index.html`; an asset is served; `/api/v1/nope` still a JSON 404; `WEB_DIST` unset → no website
- [x] `back/.env.example`: `WEB_DIST`
- [x] `back/server/src/middlewares/csrf.middleware.js`: production + `COOKIE_SECURE=false` → plain-HTTP cookie (checked in production mode: `csrf-token`, not Secure; unset → `__Host-csrf`, Secure)
- [x] `front/src/utils/upload.js`: empty `VITE_API_URL` → same-origin upload links

## Installer

- [x] `installer/windows/configure.mjs`: answers JSON → `back\.env` / `edge\.env` (new or merged, existing values kept), secrets, JWT keys, `setup-database.js`; never prints secrets
- [x] Tests for `configure.mjs` (env building, merge keeps values, no secret in output) — run with `node --test`
- [x] `installer/windows/winsw/DGSports-API.xml`, `DGSports-Recorder.xml` (auto start, restart on failure, log rotation, Recorder depends on API)
- [x] `installer/windows/installer.nsi`: pages (folder, database, this PC's IP, company + Owner, Google Drive), copy, `configure.mjs`, services, firewall 4021/8090, shortcuts, upgrade path (skip questions, keep data), uninstall (optional data removal)
- [x] `installer/windows/build.sh`: front build, back stage + `npm ci --omit=dev --os=win32 --cpu=x64` with native-binary checks, edge stage, pinned + checksummed Node / ffmpeg / WinSW downloads, `makensis`
- [x] `installer/windows/SHA256SUMS`, `.gitignore` (`stage/`, `cache/`, `out/`), `README.md` (how to build, what it installs)

- [x] `.env.standalone`: configure.mjs (templates, migration from `.env`, `DOTENV_CONFIG_PATH` for scripts), update-ip.mjs, WinSW `<env>`, installer.nsi (upgrade detection, ACLs, wording), build.sh (templates), tests — installer tests 26/26, `.exe` rebuilt
- [x] Code signing: `sign.sh` (jsign), `sign.env.example`, build.sh signs DGSports.exe + setup `.exe`, installer.nsi `!uninstfinalize` signs Uninstall.exe; `sign.env` / certs git-ignored — tried with a self-signed test certificate: all three signed, DigiCert timestamp, password never printed
- [ ] Buy a code-signing certificate (token or cloud), fill `sign.env`, build a signed release

## Docs

- [x] `docs/standalone-local-setup.md`: "Install with the .exe" section
- [x] Root `CLAUDE.md` branch note: the installer

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes (663/663, 0 lint errors); `node --test "installer/windows/test/*.test.mjs"` 11/11
- [x] `cd front && npm run lint && npm run build` passes
- [x] `installer/windows/build.sh` produces the `.exe` on macOS (94 MB NSIS installer); stage checked: Windows binaries for argon2 / sharp, no `localhost` API in the website, no source maps
- [ ] Tried on a Windows 10/11 PC: install → Admin opens at `http://<pc>:4021/admin`, Owner signs in, box enrols, a court's QR starts a game; reboot → both services back; upgrade keeps data; uninstall removes services
- [ ] Changelog entry added in `docs/changelog/unpublished/` (`ref: PLAN-011`)
- [ ] `plan.md` status set to `Done`
