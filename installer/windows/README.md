# DiGiSports Cam (standalone) — Windows installer

PLAN-011 ([plan](../../docs/plans/PLAN-011-windows-installer/plan.md)) · branch `standalone`

`DiGiSports-Cam-Setup-<version>.exe` (called `DGSports-Standalone-Setup-…` before CR-063) installs the standalone edition (CR-053) on a venue's
Windows 10/11 x64 PC:

| Folder (default `C:\DGSports`) | What |
| --- | --- |
| `node\` | Node.js 22 (`node.exe`) |
| `ffmpeg\` | `ffmpeg.exe`, `ffprobe.exe` (gyan.dev 9.1 essentials, GPL) |
| `back\` | The API **and the website** (`web\`, served on port 4021 — `WEB_DIST`), `.env.standalone`, `auth-keys\`, `.box-enroll-key`, uploads, logs |
| `edge\` | The recorder box, `.env.standalone`, `data\` (recordings) |
| `services\` | WinSW: **DiGiSports Cam API** and **DiGiSports Cam Recorder** (service IDs `DGSports-API`, `DGSports-Recorder`) (auto start, restart on failure), their logs |
| `tools\configure.mjs` | Writes the `.env.standalone` files and runs the database setup |

**MySQL is not included.** Install MySQL 8 first, with a user that can create a database.

## Build (macOS or Windows)

**Windows (Git Bash):** install Node 22+, Git for Windows and NSIS 3 (`winget install NSIS.NSIS`
— `makensis.exe` is found in Program Files), then in Git Bash from the repo:
`bash installer/windows/build.sh`. No rsync/unzip needed (it uses `cp` and PowerShell).

**macOS:**

```bash
brew install makensis            # once
installer/windows/build.sh       # → installer/windows/out/DiGiSports-Cam-Setup-<version>.exe
installer/windows/build.sh --stage   # stop before makensis, to look at installer/windows/stage/
```

It builds `front/` (same-origin API, no source maps) into `back/web`, stages `back/` with
production `node_modules` **for Windows x64** (`npm ci --os=win32 --cpu=x64`; it checks argon2's
and sharp's Windows binaries are there), copies `edge/`, and downloads Node, ffmpeg and WinSW
once into `cache/`, checked against [`SHA256SUMS`](SHA256SUMS). The version is `back/package.json`'s.

To move to a newer Node / ffmpeg / WinSW: change the name in `build.sh`, put its SHA-256 in
`SHA256SUMS` (Node's from `https://nodejs.org/dist/v<ver>/SHASUMS256.txt`, ffmpeg's from the
`.sha256` next to the zip), delete the old file in `cache/`, build.

Tests for `configure.mjs`: `node --test "installer/windows/test/*.test.mjs"`.

### Code signing

Unsigned, Windows SmartScreen says **"Unknown publisher"** (Windows 11's Smart App Control
blocks it outright). With a code-signing certificate, `build.sh` signs `DGSports.exe`, the
uninstaller and the setup `.exe` with [jsign](https://ebourg.github.io/jsign/), timestamped (the
signature stays valid after the certificate expires), and Windows names the publisher.

```bash
brew install jsign                                               # once (uses Java 11+)
cp installer/windows/sign.env.example installer/windows/sign.env  # git-ignored — fill in ONE block
installer/windows/build.sh                                       # → "signed …" lines, "Done (signed)"
```

`sign.env` takes a `.pfx` file, a USB token (YubiKey / PKCS#11) or a cloud signing service (SSL.com
eSigner, Azure Trusted Signing, DigiCert, …) — public certificates since June 2023 come only on a
token or in the cloud. The same settings work as `SIGN_*` environment variables. A signing setup
that can't run (no jsign, no `.pfx`) stops the build before it starts; `SIGN=off` builds unsigned.
Without `sign.env` the build is unsigned and says so. `installer/windows/sign.sh <file.exe>`
signs one file by hand. A new certificate earns SmartScreen's trust over its first downloads, so
the warning can still show for a while after the first signed release.

**Self-signed certificate (until one is bought):** `sign.env` can point at the DGSports
self-signed certificate in `installer/windows/certs/` (git-ignored: `dgsports-codesign.pfx` +
its password in `sign.env`; `dgsports-codesign.cer` is the public part). Windows trusts it only
on a PC where that `.cer` is installed — once per venue PC, in an **administrator** PowerShell:

```powershell
Import-Certificate -FilePath .\dgsports-codesign.cer -CertStoreLocation Cert:\LocalMachine\Root
Import-Certificate -FilePath .\dgsports-codesign.cer -CertStoreLocation Cert:\LocalMachine\TrustedPublisher
```

Then the installer and DGSports.exe show **DGSports** as the publisher there. Other PCs still see
"Unknown publisher", and SmartScreen / Smart App Control don't trust it — only a purchased
certificate fixes that. Keep the `.pfx` and its password private: anyone with both can sign
programs as "DGSports" on the PCs that trust it.

## Install (on the venue PC)

1. Install MySQL 8 and note a user/password that can create a database.
2. Reserve the PC's LAN IP in the router (the court QR signs contain it).
3. Run the `.exe` as administrator. Windows SmartScreen warns about an unknown publisher (the
   installer isn't code-signed yet): **More info → Run anyway**.
4. Answer: install folder, MySQL login, the PC's LAN IP (pre-filled), company / venue / Owner
   email and password, optionally the Google Drive OAuth client and the **SendGrid API key**
   (players' Drive links, password resets, venue alerts; empty = no email, only logged). Email
   is always sent as `DiGiSports Cam <no-reply@dynamicglobalsoft.ph>` — not asked, and an update puts
   it back if `MAIL_FROM` was changed.
5. Finish → **Open DiGiSports Cam** runs the launcher, which opens `http://<LAN IP>:4021/admin` — the
   one link for this PC, other PCs and phones (never `localhost`). Sign in as the Owner, add the
   courts, their cameras and QR signs; connect each court's Google Drive **from a browser on this
   PC**: Google only accepts a `localhost` redirect, so its sign-in passes through
   `http://localhost:4021/api/v1/oauth/google/callback` on the way back to the IP link.

The installer writes `back\.env.standalone` and `edge\.env.standalone` (from the committed `.env.example.standalone` templates; both services run with `DOTENV_CONFIG_PATH=.env.standalone`), makes the sign-in keys, sets up the database
(migrations, company, Owner, venue, box key), removes the Owner password from `.env.standalone`, limits the
secret files to SYSTEM and Administrators, installs and starts both services, opens TCP 4021
(website/API) and 8090 (live view) in Windows Firewall (all network profiles — venue Wi-Fi is
often "Public"), and adds the **DiGiSports Cam** shortcuts (desktop and Start menu, with the camera icon from
`front/public/brand/app.ico` — CR-063; an update removes the old DGSports ones).

**DGSports.exe** (the shortcuts; `launcher.nsi` + `tools\launch.mjs`) opens the Admin page. If
the website already answers it just opens the browser. If not, it asks for administrator once
(UAC), updates the LAN IP, starts **DGSports API** and **DGSports Recorder**, shows "Starting
DGSports…" until the website answers, then opens the browser. The services start with Windows
anyway, so most days it's just the browser.

**When the PC's IP changes** (the router hands out a new one), the website follows by itself:
`tools\update-ip.mjs` — the installed twin of the repo's `update-ip.sh` — points `APP_URL`,
`FRONTEND_URL` and `ALLOWED_ORIGINS` in `back\.env.standalone` at the current LAN IP each time **DGSports API**
starts, and the **DGSports IP check** scheduled task (every 5 minutes, as SYSTEM) restarts the API
when the IP has changed. `localhost` addresses are never touched (the recorder reaches the API on
`127.0.0.1`). Turn it off with `AUTO_UPDATE_IP=false` in `back\.env.standalone`; run it by hand (as
administrator) with `C:\DGSports\node\node.exe C:\DGSports\tools\update-ip.mjs [IP]`.
⚠️ Court QR signs printed before an IP change point at the old address — give this PC a **DHCP
reservation** in the venue router so its IP (and the QRs) never change.

**Update:** run a newer `.exe`. It skips the questions, stops the services, replaces the code,
keeps `.env.standalone` (an older install's `.env` is renamed to it), keys, uploads, recordings and logs, applies new migrations and starts again.
CR-063: an update over a **DGSports** install keeps its folder (`C:\DGSports`), services, firewall
rules and settings; it swaps the shortcuts and the Apps list entry to DiGiSports Cam, and sets
`APP_NAME` / `ALERT_DISCORD_USERNAME` to DiGiSports Cam where they still say DGSports
(`renameProduct()` in `configure.mjs`; a name the venue chose itself is kept).

**Uninstall:** Apps & features → DiGiSports Cam. It removes the services, firewall rules and
code, and asks before deleting settings and data. The MySQL database is never deleted.

## Troubleshooting

| | |
| --- | --- |
| Setup failed during install | The details list shows why — usually the MySQL login, MySQL not running, or an Owner password that is too short or too common. Fix it and run the installer again. |
| Website moved / QR signs stopped working | The PC got a new IP. The website follows within 5 minutes (`[update-ip]` lines in `DGSports-API.out.log`); reprint the QR signs, and add a DHCP reservation in the router so it doesn't happen again. |
| Admin doesn't open | `services.msc` → **DGSports API** running? Its log: `C:\DGSports\services\logs\DGSports-API.out.log` / `.err.log`. |
| Box not recording | **DGSports Recorder** log in the same folder; camera addresses in Admin → the court. |
| Phones can't open the QR page | Phone on the venue Wi-Fi (not a guest network with client isolation)? Firewall rule "DGSports website and API (TCP 4021)" present? |
| Change a setting | Edit `C:\DGSports\back\.env.standalone` (as administrator), then restart **DGSports API** in `services.msc`. |
| Run a back script by hand | In `C:\DGSports\back`, as administrator: `set DOTENV_CONFIG_PATH=.env.standalone` then `..\node\node.exe scripts\boxes.js` (or `setup-database.js`, …) — without it the script finds no settings. |
