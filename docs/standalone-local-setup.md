# Standalone edition — one machine at the venue

Created: 2026-12-01 · Branch: `standalone` · Related: [CR-053](change-requests/CR-053-standalone-court-qr/request.md)

How to run the **standalone edition** at a venue: the API (`back/`), the web client (`front/`)
and the recorder box (`edge/`) all on **one machine**, with the box connected to the local API.
Game videos still go from the box straight to each court's **Google Drive** (CR-040).

## Windows: install with the .exe (PLAN-011)

On a Windows 10/11 PC, use **`DGSports-Standalone-Setup-<version>.exe`** instead of the steps
below: install MySQL 8 first, run the `.exe`, answer its questions (MySQL login, this PC's LAN IP,
company, Owner). It installs everything (Node, ffmpeg, the API with the website on port **4021**,
the recorder box) as two auto-start Windows services. Build and details:
[installer/windows/README.md](../installer/windows/README.md). The rest of this page is the manual
setup (macOS, Linux, or a developer machine).

## Development: `npm run dev` (CR-053)

On a developer machine the standalone edition runs on its own settings, so `main`'s `.env` files
stay as they are: each part has a git-ignored **`.env.standalone`** (`back/`, `front/`, `edge/`).
From the repo root:

```bash
npm run dev                 # API (nodemon) + website (vite --mode standalone) + recorder box
npm run dev -- back front   # only some parts
```

The API reads `back/.env.standalone` (`DOTENV_CONFIG_PATH`), Vite `front/.env` +
`front/.env.standalone`, and the box `edge/.env.standalone` (`DOTENV_CONFIG_PATH`). The box starts
once the API answers `/health`. Output is prefixed `back │`, `front │`, `edge │`; Ctrl+C stops all.
To make a missing `.env.standalone`, copy that part's committed template and fill it in:

```bash
cp back/.env.example.standalone  back/.env.standalone    # DB login, OWNER_*, secrets
cp front/.env.example.standalone front/.env.standalone
cp edge/.env.example.standalone  edge/.env.standalone
cd back && DOTENV_CONFIG_PATH=.env.standalone npm run db:setup   # company, Owner, venue, box key
```

Turn `ALERTS_ENABLED=false` in `back/.env.standalone` if you don't want "box offline" emails
while the box isn't running.

## Why one machine

The box sends its token, the camera passwords and stream keys to the API. CR-044 lets it use plain
`http://` **only when the API is on the same machine** (loopback or one of the machine's own
addresses); anything else must be `https://`. With `back/` and `edge/` on one PC, nothing extra
is needed: no certificate and no code change.

```
Venue machine (fixed LAN IP, e.g. 192.168.1.50)
├ MySQL
├ back/  API          :4021  ◄── edge/ (http://192.168.1.50:4021, same machine → allowed)
├ front/ web client   :4020  ◄── staff browsers, players' phones on the venue Wi-Fi
└ edge/  recorder box        ──► court cameras (RTSP, LAN) and Google Drive (internet)
```

## Before you start

- [ ] One PC that stays on, on a **network cable**, with a **fixed LAN IP** (a DHCP reservation in
      the router). The court QR signs contain this address. If it changes, every sign must be
      printed again.
- [ ] Node.js 22.12+, MySQL 8, ffmpeg 5+ (see [recorder-box-installation.md](recorder-box-installation.md)
      / [recorder-box-installation-windows.md](recorder-box-installation-windows.md) for ffmpeg and pm2).
- [ ] Internet at the venue: Google Drive uploads, the Google Drive connect step and emails need it.
- [ ] The repo on the `standalone` branch: `git checkout standalone`.

## 1. back/.env

Start from `back/.env.example`. The lines that matter for a local install (`192.168.1.50` stands
for the machine's fixed IP):

| Key | Value | Why |
| --- | --- | --- |
| `PORT` | `4021` | The box and the web client reach the API here. |
| `APP_URL` | `http://192.168.1.50:4020` | The court QR signs and game links use it. Players' phones must reach it on the venue Wi-Fi, so it's the LAN IP, never `localhost`. |
| `ALLOWED_ORIGINS` | `http://localhost:4020,http://192.168.1.50:4020` | Staff can open Admin on the machine itself or from another PC. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | the venue's Google OAuth client | Needed to connect each court's Google Drive. |
| `GOOGLE_REDIRECT_URI` | `http://localhost:4021/api/v1/oauth/google/callback` | Google accepts `localhost` here, never a private IP, so **connect Drive from a browser on this machine** (`http://localhost:4020`). |
| `GOOGLE_LOGIN_REDIRECT_URI` | empty | No player sign-in in this edition. |
| `XENDIT_*` | empty | No payments in this edition. |
| `COMPANY_NAME` | e.g. `Court Kings` | The company setup makes (there is no back office in this edition). |
| `OWNER_EMAIL` / `OWNER_PASSWORD` | your Admin sign-in | The Owner setup makes with the company. Your own password, so no forced change. 8+ characters, not a common one. |
| `VENUE_NAME` | optional, default the company name | The company's one venue. Admin has no Add venue in this edition. |

Then `npm ci` and `npm run db:setup`. It applies the migrations and makes:

- the company, its Owner and its **one venue** (only when they don't exist yet; re-running never
  changes them), and
- the recorder box's enroll key, in a private file **`back/.box-enroll-key`** (readable only by
  your user, never committed). Nothing to copy: the box on this machine reads it itself. For a
  new key, delete the file and run `npm run db:setup` again (boxes already enrolled keep working).

`SUPERADMIN_*` aren't used: no back office.

> **Demo data:** `npm run db:data` empties the database and loads demo companies, then applies the
> key file to the demo's main company (Smash Point Group, sign in with its demo Owner). That
> company has two venues, so a box there needs `VENUE_ID` (see step 3).
> `npm run db:standalone` re-applies the key file on its own.

## 2. Courts

1. Sign in to Admin (`http://localhost:4020/admin`) as the Owner.
2. **Venues** opens your venue straight away. Add its **courts** there (**Add court**), then set
   up each court's camera, QR sign and Google Drive.

## 3. edge/.env (the recorder box)

| Key | Value | Why |
| --- | --- | --- |
| `API_URL` | `http://192.168.1.50:4021` (or `http://127.0.0.1:4021`) | The local API. Plain `http://` is accepted only because it's this same machine. |
| `ENROLL_KEY` | **empty** | The box reads `../back/.box-enroll-key` itself. |
| `VENUE_ID` | **empty** | The API puts the box in the company's only venue. (Set it only if the company has several venues, e.g. with demo data: Venues → the venue → Venue ID → Copy.) |
| `BOX_NAME` | e.g. `Front desk PC` | How the box is listed (`npm run boxes` in `back/`). |
| `LIVE_HOST` | empty | The box finds its LAN address; players' phones open the live view there. |
| `CERT_PATH` | empty | The web client is plain `http://` here, so the live view is too. The box logs a `security:` warning about it at start-up; that's expected. |

Run the box as the **same user** that ran `npm run db:setup`, so it can read the key file. Don't
set `NODE_TLS_REJECT_UNAUTHORIZED=0`. The box refuses to start with it.

If the box ever logs *This box was revoked* or *already refused*, fix the cause and delete
`edge/data/revoked.json` and `edge/data/enroll-refused.json` before starting it again.

## 4. Start everything

On a dev-style install, `./run.sh back front edge` starts all three and keeps the `.env` LAN IPs
current. For a long-running install, run `back/` and `edge/` under pm2 (`back/ecosystem.config.cjs`,
`edge/ecosystem.config.cjs`) and serve `front/` on port 4020.

## 5. Check it

- [ ] `edge` log: `enrolling this box … for its company's venue (key from …/back/.box-enroll-key)`, then heartbeats.
- [ ] Admin → Dashboard: the box is **online** and cameras are rolling.
- [ ] Admin → Venues → a court: the camera's live check works. Connect its **Google Drive** from a
      browser on this machine.
- [ ] Court page → **QR sign → Print sign**. Scan it with a phone on the venue Wi-Fi: the Start a
      game page opens. Start a 5-minute game, watch it live, and after it ends, find its video in the
      court's Google Drive.
- [ ] Admin → Sessions → **New game** starts a game on a court too.

## If the box and the API ever need separate machines

Plain `http://` between two machines is refused (CR-044). Serve the API over `https://` with a
certificate the box trusts (e.g. the venue's own CA, given to Node with `NODE_EXTRA_CA_CERTS`),
and point `API_URL` at that `https://` address.
