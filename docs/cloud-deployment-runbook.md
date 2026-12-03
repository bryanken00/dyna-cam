# Cloud deployment runbook — DGSports online, recording at the venue

Created: 2026-11-24 · Updated: 2026-11-24 for CR-040 (videos at the venue and on Google Drive) · 2026-12-03 for CR-054 / BUG-041 (release folders, rollback, production mode, key rotation, no backups) · 2026-12-03 for CR-055 (error alerts, JSON logs, `/health` jobs, `RATE_LIMIT_STORE=mysql`, CI — §15)

How to run DGSports with **booking, payments, the Admin and every player page in the cloud**, while
**recording and the videos stay at each venue** on its recorder box. The cloud keeps only the
database: since CR-040 the box keeps each game's video and sends it **straight to the court's
Google Drive**, and players get their game only as a Drive link. The box only ever makes outgoing
HTTPS calls (to the API and to Google), so it works the same whether the API is on the next desk or
in a data centre.

Domains below are examples — `dgsports.ph` for the website and `api.dgsports.ph` for the API.
Use your own.

---

## 1. What runs where

```
CLOUD — one server                                   EACH VENUE
┌──────────────────────────────────────────┐         ┌────────────────────────────────────┐
│ nginx (HTTPS)                            │         │ Recorder box (mini PC, pm2, edge/) │
│  ├ dgsports.ph      → front/dist (static)│◄────────┤  • records the cameras (RTSP, LAN) │
│  └ api.dgsports.ph  → API :4021 (pm2)    │  HTTPS  │  • polls jobs, sends heartbeats    │
│ MySQL 8 (no video files)                 │  out    │  • keeps game videos on its SSD    │
│ back/public/uploads (logos, previews)    │  only   │  • live view on the venue Wi-Fi    │
│ Xendit webhooks · SendGrid · Google OAuth│         │ Cameras ── LAN ── box              │
└──────────────────────────────────────────┘         └─────────────────┬──────────────────┘
        ▲  phones, TVs, staff browsers (internet)                      │ HTTPS out: video bytes
                                                     ┌─────────────────▼──────────────────┐
                                                     │ Each court's Google Drive          │
                                                     │ (players open their game there)    │
                                                     └────────────────────────────────────┘
```

| Runs in the cloud | Stays at the venue |
| --- | --- |
| Booking pages, Find my booking, online payment (Xendit) | The cameras |
| Admin portal (venues, courts, bookings, sessions, payments) | The recorder box: recording, making each game's video, sending it to Drive |
| The game page (Drive links), TV court board, court QR / check-in page | Game videos, kept on the box for the venue's keep time (7 days, CR-026) |
| Emails, venue alerts, opening each Drive upload (the court's sign-in stays here) | The live view (box → phones on the venue Wi-Fi) |
| | Restreams to Facebook / YouTube (sent from the box) |

How a game reaches the player: after End game the box makes the file, asks the API where to send
it, and the API opens a Google Drive upload with the court's sign-in and hands the box its address.
The box sends the bytes to Google in pieces (resuming after a dropped line), then the API checks the
file in Drive and shares it by link. The Google secret and the court's sign-in never leave the
cloud; the video never passes through it.

**Nothing needs to reach into a venue.** No port forwarding, no public IP, no VPN: the box polls
the API (a long-poll of up to 30 s) and uploads to Google, so a normal internet connection is
enough.

---

## 2. What you need before starting

| Item | Notes |
| --- | --- |
| A domain | Two names: the website (`dgsports.ph`) and the API (`api.dgsports.ph`). Keep both under one domain so cookies stay same-site. |
| A Linux server (Ubuntu 24.04) | 2 vCPU / 4 GB RAM is plenty for the API; 40 GB of disk is enough (no videos — the database, logos and camera previews). |
| Node.js **22.12+** on the server | `back/` requires it (`engines`). |
| MySQL 8 | On the server, or a managed database. |
| nginx + certbot | HTTPS for both names; the API runs behind nginx (`trust proxy` is already on). |
| pm2 | Keeps the API running (`back/ecosystem.config.cjs`), with `pm2-logrotate`. |
| A deploy user with SSH access | Owns `/srv/dgsports`; deploys come from a developer machine with `push.sh` (§12) over SSH + `rsync`. Needs `sudo` only for pm2. |
| SendGrid account | Every email (booking confirmations, password resets, alerts, Drive links). |
| Google Cloud project (**required**) | Players get videos only through Google Drive (CR-040). |
| Per court: a Google account with enough Drive storage | About 35 GB a week per camera — a free account's 15 GB is not enough; use Google One or Workspace. See §10. |
| Xendit account (live keys) | Online booking payment. Without it, players can only pay at the desk. |
| Per venue: a recorder box | Intel N100-class mini PC, 8 GB RAM, **SSD 1–2 TB** (it keeps a week of games, §10), **wired** to the router, a small UPS. See `edge/README.md` → Hardware. |

---

## 3. Server — install

```bash
# As the deploy user (a sudo user) on the server
sudo apt update && sudo apt install -y nginx mysql-server certbot python3-certbot-nginx rsync
# Node 22 (NodeSource), then pm2 and its log rotation (pm2's own logs grow forever without it;
# the API's files in logs/ already rotate daily and keep LOG_RETENTION_DAYS, default 90)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
sudo npm install -g pm2
sudo pm2 install pm2-logrotate
sudo pm2 set pm2-logrotate:max_size 20M
sudo pm2 set pm2-logrotate:retain 14
sudo pm2 set pm2-logrotate:compress true

# Where the deploys go (CR-054): one folder per part, each with releases/ and shared/
sudo mkdir -p /srv/dgsports && sudo chown $USER /srv/dgsports
mkdir -p /srv/dgsports/back/{releases,shared/auth-keys,shared/public/uploads,shared/logs,shared/storage}
mkdir -p /srv/dgsports/front/releases /srv/dgsports/web-app/releases
```

There is no git checkout on the server: `push.sh` (§12) uploads each release from a developer
machine. Each part's folder looks like this once deployed:

```
/srv/dgsports/back/
  releases/20261203T101500Z-617758d/   one folder per deploy: code + its own node_modules
  shared/                              .env, auth-keys/, public/ (uploads), logs/, storage/
  current  → releases/…                what pm2 runs     previous → the release before it
  DEPLOYED, deploy-history.log         what is running, who deployed it, when
/srv/dgsports/front/  (and web-app/)
  releases/<time>-<commit>/dist/       current → releases/…, dist → current/dist (nginx's root)
```

Database:

```sql
CREATE DATABASE dgsports CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'dgsports'@'localhost' IDENTIFIED BY '<a long random password>';
GRANT ALL PRIVILEGES ON dgsports.* TO 'dgsports'@'localhost';
```

---

## 4. API — `back/.env` for production

Copy `back/.env.example` to `back/.env`, then set at least these. Generate secrets with
`openssl rand -hex 32` (a different value for each).

| Setting | Production value | Why |
| --- | --- | --- |
| `NODE_ENV` | `production` | Turns on production checks; the payment sandbox is ignored. **This file decides it** — pm2 doesn't set it (BUG-041). The API refuses to start with an `https://` `APP_URL` in any other mode (CR-054). |
| `ALLOW_NON_PRODUCTION` | empty | Only on a dev/staging server that really runs development mode on https: `1`. |
| `PORT` | `4021` | nginx proxies to it. |
| `APP_NAME` | `DGSports` | Name in emails. |
| `APP_URL` | `https://dgsports.ph` | **The website**, not the API: every link the API builds (booking pages, game pages, TV board, emails, checkout return) starts with it. |
| `FRONTEND_URL` | `https://dgsports.ph` | |
| `ALLOWED_ORIGINS` | `https://dgsports.ph` | CORS — the website is the only browser origin. |
| `COOKIE_SECURE` | `true` | HTTPS only. |
| `ALLOW_CROSS_SITE_CSRF` | `false` | Website and API share `dgsports.ph`, so it's same-site. |
| `COOKIE_SAME_SITE` | `strict` (or empty) | CR-056: the refresh-token cookies. `strict` works because the website, the player app and the API are all under `dgsports.ph` (one "site"). |
| `COOKIE_DOMAIN` | **empty** | CR-056: each refresh cookie then belongs to the host the app called it through — `dgsports.ph` for the website, the player app's own host for it (both pass `/api/v1` to the API, see nginx below). Set it (e.g. `.dgsports.ph`) only if one app reaches the API under more than one host name. |
| `LOGIN_FREE_ATTEMPTS` / `LOGIN_MAX_DELAY_SECONDS` | empty (3 / 30) | CR-056: after 3 wrong passwords in a row an account's next try waits 1, 2, 4 … s, at most 30 s — no lock-out. `LOGIN_MAX_FAILED_ATTEMPTS` / `LOGIN_LOCK_MINUTES` are no longer read: delete them. |
| `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASS` / `DB_DATABASE` | the database above | |
| `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` | DGSports' back-office login (8+ char password) | Both required: `db:setup` creates **only** this account (PLAN-008) — no company or Owner. Sign in at `/backoffice`, then onboard companies there (each gets its Owner). |
| `ISSUER` / `AUDIENCE` | e.g. `dgsports` / `dgsports-users` | JWT claims. |
| `CSRF_SECRET`, `LOG_SALT`, `UPLOAD_URL_SECRET` | random, 32+ chars | Required; placeholders are refused in production. |
| `DEVICE_SECRET_KEY` | random, 32+ chars | Encrypts camera passwords, stream keys, Drive sign-ins and every company's Xendit keys. **Save it in DGSI's password manager** (shared with one other trusted person) — losing it makes all of them unreadable. Change it only by rotating (§13). |
| `DEVICE_SECRET_KEY_PREVIOUS` | empty | Only during a key rotation (§13). |
| `API_PUBLIC_URL` | `https://api.dgsports.ph` | Builds each company's Xendit webhook URL (PLAN-008). |
| `SENDGRID_API_KEY` / `MAIL_FROM` | your key / `DGSports <no-reply@dgsports.ph>` | Verify the sender (or the domain) in SendGrid first. |
| `XENDIT_SECRET_KEY` / `XENDIT_CALLBACK_TOKEN` | usually empty | PLAN-008: each company connects its own Xendit in Admin → Payments → Online payment. These are only an existing install's "Default company" fallback. See §6. |
| `PAYMENT_SANDBOX` | `false` | |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | from Google Cloud | Required: every court's videos go to its Google Drive. |
| `GOOGLE_REDIRECT_URI` | `https://api.dgsports.ph/api/v1/oauth/google/callback` | Also add it in Google Cloud as an authorised redirect URI. |
| `GOOGLE_LOGIN_REDIRECT_URI` | `https://api.dgsports.ph/api/v1/auth/google/callback` | PLAN-006: players sign in with Google to book online. **Required for online booking** — without it the booking page says "call the venue". Also an authorised redirect URI in Google Cloud. |
| `ALERT_DISCORD_WEBHOOK_URL` | a Discord channel's webhook | **Set it** (CR-055): box offline / disk full / uploads piling up / box needs updating, **and the error alerts** — API 5xx, failed background jobs, crashes, recorder boxes' own errors. There is no Sentry; this and the log files are how problems are noticed (§15). |
| `certPath` | **empty** | nginx handles HTTPS for the API. |
| `TRUST_PROXY` | `loopback` | BUG-043: only nginx on this server may report the client's address, so rate limits and the audit trail count real clients. |
| `RATE_LIMIT_STORE` | `mysql` | CR-055: rate-limit counts in the `rate_limits` table (migration 060), shared by every API process — needed before a second one runs, harmless with one. (`redis` is gone.) |
| `TIMEZONE` | `Asia/Manila` | |

---

## 5. First start

1. Put the production `.env` (§4) at `/srv/dgsports/back/shared/.env` (`chmod 600`).
2. **From a developer machine**, in `back/` with `REMOTE_DIR_PROD=/srv/dgsports/back`,
   `PM2_PORT_PROD=4021` and `DEPLOY_HOST=<ssh host>` in its `.env`, on `main`:
   `./push.sh --prod`. It uploads the first release, installs it and starts it under pm2 — and
   stops with "doesn't answer /health", because there are no keys or tables yet. That's expected
   once.
3. On the server:

   ```bash
   cd /srv/dgsports/back/current
   npm run keys              # JWT signing keys into shared/auth-keys
   npm run db:setup          # every migration + permissions + the first super admin
   sudo pm2 restart 4021:api-dgsports && sudo pm2 save
   sudo pm2 startup          # start on boot (run the command it prints)
   ```

4. Save `DEVICE_SECRET_KEY` and the super admin password in DGSI's password manager.

Later updates are `./push.sh --prod [--migrate]` (§12).

**Never run `npm run db:data` on the server** — it empties the database to load demo data (it
refuses `NODE_ENV=production`, but don't rely on that).

### Website build

Built on the developer machine by `push.sh`, from `front/.env.production` (and the same for
`web-app/`):

```bash
VITE_API_URL=https://api.dgsports.ph
VITE_SOCKET_URL=https://api.dgsports.ph
VITE_APP_NAME=DGSports
VITE_STORE_KEY=dgsports
VITE_APP_ENV=production
VITE_SENTRY_DSN=
```

`VITE_*` values are baked into the build — deploy again after changing them. `push.sh` deletes the
build's `.map` files before uploading (BUG-041): the source is never served.

### nginx

`/etc/nginx/sites-available/dgsports` (then `ln -s` it into `sites-enabled`, `nginx -t`,
`systemctl reload nginx`, and `sudo certbot --nginx -d dgsports.ph -d api.dgsports.ph`):

```nginx
# The website: a single-page app — every unknown path serves index.html
server {
    server_name dgsports.ph;
    root /srv/dgsports/front/dist;      # a link to current/dist (CR-054)
    index index.html;
    location / {
        try_files $uri $uri/ /index.html;
        # CR-056: only the site's own scripts run (no inline script — index.html loads
        # /boot.js). connect-src https:/wss: covers the API, each venue's recorder-box
        # live view and Sentry; img-src https: the signed upload links and maps.
        add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: wss:; media-src 'self' blob: https:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    }
    # The site calls the API on its own address (/api/v1, /public/uploads — `VITE_API_URL` is
    # only the dev proxy's target), so pass those paths to the API. The sign-in cookies
    # (CR-056) then belong to this host, and every call is same-origin.
    location ~ ^/(api/v1|public/uploads)/ {
        proxy_pass http://127.0.0.1:4021;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 20m;
        proxy_read_timeout 120s;
    }
    # A tab opened before a deploy still loads its old chunks from the previous release
    location /assets/ {
        root /srv/dgsports/front;
        try_files /current/dist$uri /previous/dist$uri =404;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
    listen 80;
}

# The API
server {
    server_name api.dgsports.ph;

    # No videos come here (CR-040): the largest upload is a logo or a camera preview (3 MB)
    client_max_body_size 20m;
    # Recorder boxes long-poll for 30 s
    proxy_read_timeout 120s;
    proxy_send_timeout 120s;

    location / {
        proxy_pass http://127.0.0.1:4021;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
    listen 80;
}
```

The player app (`web-app/`, PLAN-009) gets the same `location /` and `/api/v1` blocks, with the same
`Content-Security-Policy` (its `index.html` loads `/theme.js`, no inline script). nginx doesn't
pass an `add_header` down into a `location` that has its own (the `/assets/` one): keep the
policy in `location /`, which serves every page.

**Link previews and the service worker (CR-058).** Messenger, Facebook, Viber, WhatsApp and the
like don't run the app's JavaScript, so a shared player-app link would preview as plain
"DGSports". nginx sends **only link-preview crawlers** asking for a venue's booking link, a
tournament or an Open Play session to the API's `/api/v1/og/…`, which answers a small page with
that venue's or event's name, picture and date (Open Graph / Twitter tags); players get the app as
usual. Put the `map` at the top of the sites file (outside any `server`), and the rest in the
**player app's** `server` block (also in the website's, if the player app shares its host — no
`PLAYER_APP_URL`):

```nginx
# Link-preview crawlers, by user agent (case-insensitive)
map $http_user_agent $link_preview_bot {
    default 0;
    "~*(facebookexternalhit|facebot|twitterbot|whatsapp|slackbot|telegrambot|discordbot|linkedinbot|skypeuripreview|viber|pinterestbot|redditbot|embedly|iframely|applebot|bluesky)" 1;
}

server {
    # … the player app: server_name, root, location /, /api/v1, /assets/ as above …

    # CR-058: a venue's booking link, a tournament, an Open Play session — crawlers get the
    # API's preview page, people get the app. (`if` with `rewrite … last` is one of the safe
    # uses of `if` in a location.)
    location ~ ^/(book|events|open-play)/[A-Za-z0-9_-]+/?$ {
        if ($link_preview_bot) {
            rewrite ^/(.+?)/?$ /__og/$1 last;
        }
        try_files $uri /index.html;
        # This location has its own add_header, so it repeats location /'s headers
        add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: wss:; media-src 'self' blob: https:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    }
    location ^~ /__og/ {
        internal;
        rewrite ^/__og/(.*)$ /api/v1/og/$1 break;
        proxy_pass http://127.0.0.1:4021;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # CR-058: the service worker and its Workbox runtime — always checked for a new version
    # (the app then offers "New version — Reload"). Same headers as location /.
    location ~ ^/(sw\.js|workbox-[A-Za-z0-9_-]+\.js)$ {
        try_files $uri =404;
        add_header Cache-Control "no-cache" always;
        add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: wss:; media-src 'self' blob: https:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" always;
        add_header X-Content-Type-Options "nosniff" always;
    }
}
```

The preview page names no business IDs and shows only what the public page shows. Its picture is
the venue's logo as a signed link that lasts 30–60 days (Messenger and Facebook copy the picture
when they first read the page), or the app's icon when there's no logo. An unknown or turned-off
link gets the generic DGSports preview. Rate limit: `RATE_LIMIT_OG_POINTS` per IP per minute
(default 60). Set `VITE_PUBLIC_URL` in `web-app/.env.production` to the player app's own
`https://` address, for the default preview picture in its `index.html`. Check a link with
Facebook's Sharing Debugger (developers.facebook.com/tools/debug) after the deploy, or with
`curl -A facebookexternalhit/1.1 https://<player app>/book/<booking link token>`.

**Sign-in cookies (CR-056).** Refresh tokens are never in the page or its storage any more: the
API sets them as HttpOnly cookies, each sent back only to its own sign-in routes —
`__Secure-dgs_staff_refresh` (path `/api/v1/admin/auth`), `__Secure-dgs_backoffice_refresh`
(`/api/v1/backoffice/auth`) and `__Secure-dgs_player_refresh` (`/api/v1/player/session`), all
`Secure`, `SameSite=Strict`, no `Domain` unless `COOKIE_DOMAIN` is set. So: serve the API over
https only, keep `ALLOWED_ORIGINS` to the website and the player app, and don't put anything else
(a blog, a third-party tool) under `dgsports.ph` that runs other people's scripts — it would count
as the same site. After the first deploy with CR-056 everyone signs in once more (the tokens the
browsers held are no longer accepted). The mobile app keeps its own token in the phone's secure
storage, as before.

Open only 80 and 443 to the internet (`sudo ufw allow 'Nginx Full' && sudo ufw allow OpenSSH &&
sudo ufw enable`). MySQL and port 4021 stay private.

**Check:** `https://dgsports.ph` shows the landing page; `https://dgsports.ph/admin` signs in with
the Owner's email and the printed password (you're asked to choose a new one).

---

## 6. Accounts that call back

- **Xendit** → Settings → Webhooks: set **Invoices paid** and the refund webhooks to
  `https://api.dgsports.ph/api/v1/webhooks/xendit`; copy the **Verification token** into
  `XENDIT_CALLBACK_TOKEN`. API keys → a secret key with Money-in (Write) and Refunds (Write) into
  `XENDIT_SECRET_KEY`. Test once with the test-mode keys before switching to live ones.
- **Google Cloud** (required — players get their games from Drive): enable the Drive API; OAuth consent screen External with
  `openid`, `email`, `.../auth/drive.file`, and **publish it** (in "Testing", sign-ins drop after
  7 days); an OAuth client "Web application" with the redirect URI from §4. PLAN-006 (players sign
  in with Google): also add the scopes `.../auth/userinfo.email` and `.../auth/userinfo.profile`
  (Data Access), the second redirect URI `GOOGLE_LOGIN_REDIRECT_URI`, and the Branding links
  (home page, privacy policy, terms) — Google shows the app name on its sign-in screen.
- **SendGrid**: verify `MAIL_FROM` (Single Sender) or authenticate `dgsports.ph`.

Restart the API after changing `.env`: `sudo pm2 restart 4021:api-dgsports` (the name `sudo pm2 ls`
shows). Never start it by hand with `pm2 start` from inside `current/` — pm2 would remember the
release folder instead of the `current` link, and later deploys wouldn't take effect.

---

## 7. Each venue — the recorder box

On site, with the box **wired** to the venue router and on the same network as the cameras.
Box setup step by step: [Windows PC](recorder-box-installation-windows.md) or [Mac](recorder-box-installation.md).

1. **In the Admin** (cloud): Venues → add the venue → add its courts with each camera's RTSP URL.
   Copy the venue's ID (Venues → the venue → **Venue ID**, with its copy button).
2. **On the box** (Ubuntu 24.04 / Debian 12) — full detail in `edge/README.md` → Install:

   ```bash
   sudo apt install -y ffmpeg chrony git      # chrony: the clock must be right
   # Node 20.12+ (NodeSource or nvm), then:
   sudo npm install -g pm2
   git clone <your repo URL> ~/dgsports && cd ~/dgsports/edge
   npm ci --omit=dev
   cp .env.example .env
   ```

3. **`edge/.env`:**

   | Setting | Value |
   | --- | --- |
   | `API_URL` | `https://api.dgsports.ph` (no trailing slash, no `/api`) |
   | `ENROLL_KEY` | the company's enroll key: back office → the company → **Box enroll key** → Generate (shown once) |
   | `VENUE_ID` | the venue's ID from step 1 |
   | `BOX_NAME` | e.g. `bigpickle-box-1` |
   | `LIVE_HOST` / `CERT_PATH` | see §8 (live view over HTTPS) |

4. **Start it:** `npm run pm2:start && pm2 save && pm2 startup`, and rotate its logs:
   `pm2 install pm2-logrotate && pm2 set pm2-logrotate:max_size 20M && pm2 set pm2-logrotate:retain 10`. On first start the box enrols
   itself and keeps its own token in `data/device.json`; `ENROLL_KEY` / `VENUE_ID` aren't needed
   after that — delete `ENROLL_KEY` from its `.env`, **Turn off** the company's key in the back
   office, and harden the box: [Recorder box security](recorder-box-security.md).
5. **Check:** on the server, `cd back && npm run boxes` lists the box with its venue and last
   heartbeat; in the Admin, the venue's courts show their cameras recording (Dashboard / venue
   health). A box can be revoked with `npm run boxes:revoke -- <name or id>`.
6. **Connect each court's Google Drive:** Admin → Setup → the court → Google Drive → Connect, and
   sign in with that court's Google account. Until then the box keeps the court's games and players
   get no video; connecting sends them.
7. **Firewall on the box:** `sudo ufw allow 8090/tcp` (live view, venue Wi-Fi only). Nothing else
   needs to be open.

---

## 8. Live view on the venue Wi-Fi (HTTPS)

The live picture on the game page and the session device comes **straight from the box** to phones
on the venue Wi-Fi — it never goes through the cloud. Once the website is `https://`, browsers
refuse a plain-`http://` video from the box (mixed content), so the box needs a certificate too
(CR-002; `edge/README.md` → HTTPS).

1. Pick a name per box under your domain, e.g. `bigpickle-1.live.dgsports.ph`.
2. **DNS:** a public A record from that name to the box's **LAN IP** (e.g. `192.168.1.50`). Give
   the box a fixed LAN IP (a DHCP reservation on the venue router).
3. **Certificate:** the box isn't reachable from the internet, so use Let's Encrypt's **DNS
   challenge** — easiest as one wildcard `*.live.dgsports.ph` issued on the server
   (`certbot certonly --manual --preferred-challenges dns -d '*.live.dgsports.ph'`, or your DNS
   provider's certbot plugin for automatic renewal) and copied to each box.
4. **On the box:** put `privkey.pem`, `cert.pem`, `chain.pem` in a folder the pm2 user can read; set
   `CERT_PATH` to it and `LIVE_HOST=bigpickle-1.live.dgsports.ph`; `pm2 reload all`. Renewed files
   are picked up within 6 hours without a restart.
5. **Venue Wi-Fi:** phones must be on a network that can reach the box — a guest network with
   client isolation blocks it.

People away from the venue watch through the court's Facebook / YouTube restream instead.

---

## 9. The session device app

The phone/tablet app pairs with a game through the API. Set `EXPO_PUBLIC_API_URL=https://api.dgsports.ph`
in `app/.env` and **make a new build** (EAS) — the value is baked into the app. Installed copies
keep the old address until they update.

---

## 10. Sizing — upload speed, box disk and Google Drive

A whole game is about **250 MB per camera per 30 minutes** (a 31-minute test game was 261 MB),
i.e. about **1.1 Mbit/s per recording camera**, and ≈ 0.5 GB per camera-hour.

| | Rule of thumb | Example: 4 courts, 1 camera each, 10 h of games a day |
| --- | --- | --- |
| **Venue upload speed** (sustained, to Google) | ≥ 1.1 Mbit/s × cameras recording at once, plus headroom | ≥ 5 Mbit/s up, ideally 10+ |
| **Box disk** (it keeps every game for the keep time) | ≈ 0.5 GB per camera-hour × hours a day × 7 days, plus the rolling buffer | 4 × 10 × 0.5 × 7 ≈ **140 GB** — a 1 TB SSD leaves room |
| **Google Drive per court** | ≈ 0.5 GB per camera-hour × hours a day × 7 days (Drive keeps it as long as the box) | 10 × 0.5 × 7 ≈ **35 GB** per court — more than a free account's 15 GB |
| **Cloud server disk** | No videos | 40 GB |

Two cameras on a court double the box and Drive figures. A box that can't keep up queues its
uploads (they survive restarts) and the "uploads piling up" alert fires after
`ALERT_BACKLOG_MINUTES`. Under `DISK_CRITICAL_MB` the box removes the oldest videos already on Drive
first, so recording never stops. Admin → Dashboard shows each box's kept videos and free disk.

---

## 11. When the venue's internet drops

| Situation | What happens |
| --- | --- |
| Internet drops **during** a game | Recording carries on. The box keeps that game's footage (it's on the box's cached game list), makes the video, and sends it to Drive when the line is back — a half-sent video resumes where Google stopped. |
| Internet drops **while a video is going to Drive** | The box keeps it and resumes later (Google keeps the half-sent file about a week). The game page shows "sending to Google Drive N%". |
| Internet is down **when a player checks in** | Check-in happens in the cloud, so the phone can't check in. If it does check in but the box can't hear about it, the box has only its 3-minute rolling buffer — the start of that game can be lost. |
| Internet is down for staff | The Admin and bookings are in the cloud; staff need any internet (e.g. mobile data). |
| Power cut at the venue | No recording during the cut (a UPS helps); the box's queue survives the reboot. |

A backup mobile-data connection on the venue router is worth it.

---

## 12. Deploying an update

From a developer machine, on `main` with nothing uncommitted (each script checks):

```bash
cd back    && ./push.sh --prod --migrate   # lint + tests, upload, npm ci, migrate, switch, reload, /health
cd ../front   && ./push.sh --prod          # lint + build, maps deleted, upload, switch
cd ../web-app && ./push.sh --prod
```

Read the release's changelog (`docs/changelog/published/`) for new `.env` settings first — they
go in `back/shared/.env` on the server.

**What a deploy does (CR-054).** Each one uploads to a new `releases/<time>-<commit>/` folder
(`rsync`, so the server holds exactly the committed files — BUG-041), links `shared/` into it,
installs exactly `package-lock.json` (or reuses the previous release's `node_modules` when the
lock file didn't change; `--install` forces `npm ci`), runs migrations with `--migrate`, then
switches `current` to it and reloads pm2. If the API doesn't answer `/health` within ~40 s it
switches straight back to the previous release and the deploy fails. The last 5 releases are kept.

**Undo a deploy:** `./push.sh --prod --rollback` (in `back/`, `front/` or `web-app/`) switches
`current` back to the release that ran before and reloads — well within a minute. Migrations are
**not** undone, which is why every migration must be backward compatible (`backend-conventions` →
schema-conventions, Rule 3): add tables and nullable columns; drop or rename only in a later
release, after the code stopped using them.

**The first deploy with release folders** moves the old layout over by itself: the API's `.env`,
`auth-keys/`, `public/`, `logs/`, `storage/` go to `shared/` (links are left behind so the running
API keeps working), and pm2's process is re-created from `current/` (a few seconds offline, once).
For `front/` and `web-app/` the old `dist/` becomes the first rollback target and `dist` becomes a
link — nginx needs no change for that (add the `/assets/` block from §5 for open tabs). After the
first successful deploy the old code in `back/` (`server/`, `node_modules/`, …) is unused and can
be deleted.
Recorder boxes update separately: `cd ~/dgsports && git pull && cd edge && npm ci --omit=dev &&
pm2 reload all`.

**Moving to videos on the box and Drive (CR-040).** This update changes how videos travel, so do it
in this order:

1. Update the API to the release with the box-to-Drive upload but **before** the switch-over
   (CR-040 Phase 1–3) — old boxes keep uploading to the server meanwhile.
2. Update **every** recorder box (`npm run boxes` shows each box's agent version). An updated box
   reports `drive-direct`; after step 5 the Dashboard flags any box that doesn't.
3. Connect each court's Google Drive (§7 step 6).
4. Wait **7 days** (the keep time), so the videos still on the server age out.
5. Then deploy the switch-over (CR-040 Phase 4): the API stops taking uploads and stops serving
   video files. A box that wasn't updated gets no games to send (its games wait for it) and raises
   "Recorder box needs updating" on the Dashboard and in alerts.

---

## 13. Backups and secrets

- **Database: no backups, by decision** (owner, 2026-12-03 — CR-054). There is no nightly dump
  and no copy before a migration. If the server's disk or database is lost, every company, venue,
  booking, payment record and stored Xendit key is lost with it, and a bad migration can't be
  undone — which is why a deploy rolls back by code only (§12). Revisit when the first paying
  company goes live.
- **Uploads** (`back/shared/public/uploads`: logos, camera previews, profile pictures): not backed
  up either.
- **Videos** aren't on the server: each box keeps its venue's games for the keep time and each
  court's Google Drive has the player copies.
- **Secrets — keep a copy off the server:** `DEVICE_SECRET_KEY` (and the rest of
  `back/shared/.env`) in DGSI's password manager, shared with one other trusted person.
  `shared/auth-keys/` can be made again (`npm run keys`), but that signs everyone out.

**Rotating `DEVICE_SECRET_KEY`** (CR-054; after someone who knew it leaves, or if it may have
leaked). Stored secrets carry the id of the key that wrote them (`v2:<keyId>:…`), so:

1. Make a new key (`openssl rand -hex 32`) and save it in the password manager next to the old one.
2. In `back/shared/.env`: `DEVICE_SECRET_KEY_PREVIOUS=<old key>`, `DEVICE_SECRET_KEY=<new key>`;
   `sudo pm2 restart 4021:api-dgsports`. Everything keeps working — old values are read with the
   previous key, new ones are written with the new key.
3. `cd /srv/dgsports/back/current && npm run secrets:reencrypt -- --dry-run`, then without
   `--dry-run`. It re-encrypts camera addresses, stream keys, Drive sign-ins and uploads,
   live-view keys and companies' Xendit keys, and must end with **0 unreadable**. Safe to run
   again. Each camera's setup page may show "checking" until the box's next report.
4. Remove `DEVICE_SECRET_KEY_PREVIOUS`, restart, and check one camera preview, one Drive
   connection and one company's Online payment page. Then delete the old key from the password
   manager.

---

## 14. Go-live checklist — first venue, end to end

- [ ] `https://dgsports.ph` and `https://dgsports.ph/admin` load with a valid certificate
- [ ] Owner signed in and chose a new password; staff accounts created
- [ ] A test email arrives (Admin → forgot password, or a booking confirmation)
- [ ] Venue, courts and cameras added; the box enrolled (`npm run boxes`) and its cameras show recording
- [ ] Booking settings: opening hours and rates; online booking link turned on
- [ ] Sign in with Google on the venue's booking page; the account menu shows your photo
- [ ] A test booking paid online (Xendit test mode first): the booking turns Paid; Payments shows it, and it's in My games
- [ ] At the court, open the booking (My games or the confirmation email) and tap **I'm at the court — start recording**: the game starts and the game page shows it recording
- [ ] Live view plays on a phone on the venue Wi-Fi (`https://<box>.live.dgsports.ph:8090`)
- [ ] Each court's Google Drive connected (Admin → Setup → the court → Google Drive)
- [ ] End the game: the game page shows "sending to Google Drive", then **Open in Google Drive**; the link plays on a phone with no Google sign-in
- [ ] TV court board link opened on the venue TV (Bookings → TV board)
- [ ] Pull the venue's internet cable for a minute mid-game (and once while a video is going to Drive), plug it back: the video still arrives on Drive
- [ ] Venue alerts reach Discord / email when the box is switched off for longer than `ALERT_GRACE_MINUTES`
- [ ] CR-055: an uptime monitor checks `https://api.dgsports.ph/health` every minute (§15); a deliberate error shows up in Discord and in `logs/error-*.log`

---

## 15. Monitoring — error alerts, logs, `/health` (CR-055)

There is no Sentry (owner, 2026-12-03): problems reach you through **Discord** and the **log
files**, and an outside **uptime monitor** watches `/health`.

**Discord error alerts** (`ALERT_DISCORD_WEBHOOK_URL`, §4 — the same webhook as the venue alerts).
The API posts one when:

- a request fails with a 5xx (the route, request ID, company);
- a background job fails (bookings, Drive emails / deletes, venue alerts, clips);
- the API crashes (pm2 restarts it);
- a recorder box reports one of its own errors (`POST /api/v1/device/errors`; boxes from this
  release on — older boxes keep working without it).

Every alert is scrubbed — no player or booking links, tokens, query strings, emails, camera
passwords or stream keys — and the same error is sent at most once per 10 minutes (the next one
says how many were held back), with at most 20 alerts of all kinds per 10 minutes
(`ALERT_ERROR_WINDOW_MINUTES`, `ALERT_ERROR_MAX_PER_WINDOW`). A box sends at most one report per
error kind per 10 minutes and 30 an hour; the API takes 60 an hour per box
(`RATE_LIMIT_DEVICE_ERRORS_POINTS`).

**Logs** are in `/srv/dgsports/back/shared/logs/` (each release's `logs/` points there), rotated
daily, kept `LOG_RETENTION_DAYS` (90):

| File | What |
| --- | --- |
| `combined-YYYY-MM-DD.log(.gz)` | everything from `info` up, including **one access line per request** (`"type":"access"`, method, scrubbed URL, status, duration) |
| `error-YYYY-MM-DD.log(.gz)` | errors only (with stacks), incl. `"Recorder box error"` lines |
| `http-YYYY-MM-DD.log(.gz)` | unexpected request errors with the masked body / query |

One JSON object per line, each with the request's `requestId` (also sent back in the
`X-Request-Id` header), `companyId`, `accountId` / `playerId` / `platformAdminId`, `venueId` /
`deviceId` — or `job` for a background job:

```bash
cd /srv/dgsports/back/shared/logs
grep -h '"requestId":"<id>"' combined-*.log                        # one request, start to end
zcat -f error-*.log* | jq -c 'select(.companyId == "<companyId>")'  # a company's errors
zcat -f combined-*.log* | jq -c 'select(.job == "bookingMaintenance" and .level == "error")'
```

pm2's own log (`sudo pm2 logs`) gets the same JSON lines.

**`/health`** (no login; `https://api.dgsports.ph/health`) answers `200 {"status":"ok"}` or
**`503 {"status":"degraded"}`** when the database is down or a background job's last success is
older than 5× its interval (bookings, venue alerts: 5 min; Drive emails / deletes: 2½ min; clips:
50 min; a process that just started gives its jobs that long before counting). `jobs` lists each
job's `lastSuccessAt`. The jobs' state is shared in the `job_runs` table (migration 060), and each
job runs in one API process at a time (a MySQL lock), so a second API process is safe for the jobs;
`RATE_LIMIT_STORE=mysql` makes the rate limits shared too. (Uploads still live on this server's
disk — a second *server* needs object storage first.)

**Uptime monitor** — set one up outside the server (UptimeRobot, Better Stack, Healthchecks…):
an HTTP(S) check of `https://api.dgsports.ph/health` every 1 minute that alerts when the status
isn't 200, to the same Discord channel (and the on-call phone). It catches what the API can't
report itself: the server down, nginx down, the database down, a job that stopped.

**Booking emails** that SendGrid couldn't take for a moment (unreachable, timeout, 429, 5xx) are
tried again by the booking job after 1, 5, 15, 30 and 60 minutes; one SendGrid refused for good
(a bad address) is not retried.

**CI** (`.github/workflows/ci.yml`): every push and pull request runs the API's lint and tests
(MySQL in a container), the box's lint and tests, and both web apps' lint and build; a red ✗ on
the commit means don't deploy it. Dependabot (`.github/dependabot.yml`) opens weekly update pull
requests for `back/`, `edge/`, `front/`, `web-app/` (security fixes only for `app/`, whose packages
follow the Expo SDK); turn on "Dependabot security updates" in the repository settings.
