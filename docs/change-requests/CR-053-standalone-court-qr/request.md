# CR-053 · Standalone edition: three modules, court QR starts the game

> **Status:** In progress · **Requested:** 2026-12-01 · **Requested by:** bryanken00 · **Size:** L
> **Checklist:** [checklist.md](checklist.md) · **Plan:** — · **Related:** [CR-027](../CR-027-player-start-game-qr/request.md) (players start a game from the court QR), [CR-034](../CR-034-court-qr-booking-only/request.md) and [CR-045](../CR-045-no-court-qr-no-booking-code/request.md) (which took it away), [CR-039](../CR-039-new-game-always-free/request.md) (free games)

## Revisions

- 2026-12-01 — bryanken00: *"Also this sessions the staff can start recording if player to
  ask."* Sessions gets **New game** back (CR-039 removed it): staff pick the court, game time,
  optional player name / phone / email and maximum saves; it records at once, is free, and goes
  straight on to pairing the court's device.
- 2026-12-01 — bryanken00: *"also this edge must be connect to local."* Decided: `back/`,
  `front/` and `edge/` run on **one machine** at the venue, and videos still go to Google Drive. The
  box already accepts plain `http://` to an API on its own machine (CR-044), so no code change:
  setup written up in [standalone-local-setup.md](../../standalone-local-setup.md).
- 2026-12-01 — bryanken00: *"can we remove this backoffice on standalone?"* The back office goes:
  no `/backoffice` pages and no `/api/v1/backoffice/*`. What it did moves into `npm run db:setup`
  (and `db:data`), from `back/.env`: the one company (`COMPANY_NAME`) and its Owner
  (`OWNER_EMAIL`, `OWNER_PASSWORD` — the installer's own password, no forced change), made only
  when no company exists yet; and the box enroll key (`BOX_ENROLL_KEY`, at least 32 characters)
  stamped on that company on every run — the same value goes in `edge/.env` as `ENROLL_KEY`. No
  super admin is created.
- 2026-12-01 — bryanken00: *"we should remove the ENROLL_KEY and VENUE_ID on standalone. Also no
  creation of venue direct to create court if standalone."* (1) **One venue:** setup also makes the
  company's venue (`VENUE_NAME`, default the company name); Admin → Venues opens it directly (its
  courts and **Add court**), with no Add venue or Delete venue. (2) **No `ENROLL_KEY` / `VENUE_ID`
  in `edge/.env`:** setup writes the box enroll key to a private file, `back/.box-enroll-key`
  (0600, git-ignored; `BOX_ENROLL_KEY` is gone), and the box on the same machine reads it; a box
  that sends no venue is enrolled into its company's only venue. A key is still required — "same
  machine" alone can't be trusted, because the web client's dev server forwards `/api` from the
  same machine.
- 2026-12-02 — bryanken00: *"create separate .env for this standalone and git ignore it … npm run dev
  → this will run the .env.standalone for frontend, backend and edge."* Each part gets its own
  git-ignored `.env.standalone`; a root `npm run dev` starts the API (`DOTENV_CONFIG_PATH`), the web
  client (`vite --mode standalone`) and the recorder box (`DOTENV_CONFIG_PATH`, now honoured by
  `edge/`) together, so `main`'s `.env` files stay untouched.
- 2026-12-02 — bryanken00 (for their boss): *"On mobile view … you need to scroll to start game. can
  you remove this part? also indicate here that will auto end if reach the time limit set."* The
  Start a game page drops the 30 min / 1 h / 1 h 30 min / 2 h buttons (players type Hours and
  Minutes), and the hint under them now says the game ends automatically when its time is up.
- 2026-12-02 — bryanken00: *"Remove this part. email is required"* and *"We can remove the header on
  this page."* The Start a game page asks only for the game time and the player's **email**, now
  required (it gets the game's Drive link) — no Name or Phone number; the API refuses a start without
  a valid email. The page has no top bar (logo and theme picker), so Start game sits higher.
- 2026-12-02 — bryanken00: *"Can we make 15 cuts? for the clip by default? not 5."* A game started
  from the court QR allows **15 saves** (was 5), and Sessions → New game's Maximum saves starts at 15
  (staff can still pick 1–20). Games already started keep their limit.
- 2026-12-02 — bryanken00: *"This must not limited to 3hrs."* Decided: **12 hours**. A game from the
  court QR or Sessions → New game can be 5 minutes to 12 hours (was 3 h), and Add time can stretch a
  game to 12 hours in all (was 6 h).
- 2026-12-02 — bryanken00: *"remove the pairing device. this not needed anymore."* Sessions has no
  pairing: no **Pair a device** in a game's ⋮ menu, no device count under its status, no devices
  section in its details, and New game no longer goes on to pairing (the drawer just closes). The
  pairing API stays in the code, unused by the website.

> **Branch:** `standalone` only. This edition is **not** merged into `main`; `main` keeps booking,
> payments and the player app.

## Requested change

> Make a new branch for this, named standalone. This standalone is like our previous process — we
> will deploy only /back and /front. On front: no booking. It has 3 modules only, no payment:
> Dashboard, Venues, DGSports › Sessions. Then on Venue each court can have a QR code to scan by
> the player to make a record for their court.

A slimmed-down edition for venues that don't use online booking or payments:

- Staff see only **Dashboard**, **Venues** and **DGSports › Sessions**.
- Each court has a printable **QR sign** again. A player scans it, enters how long they'll play
  (and optionally a name, phone and email), taps **Start game**, and the camera records the whole
  game. They land on their game's page: live view, save their best moments, and the Google Drive
  link when it's done.
- Nothing is paid for anywhere: every game is free.

## Today

On `main`, players must book online (signed in with Google) and pay first, then start recording
from their booking's page. There is no court QR (CR-045 removed it). Admin has Bookings, Open
Play, Tournaments, Clubs, Sessions, Payments, Users, Roles and Audit Trail; a venue's page has its
booking link, booking rules and closures; the Dashboard shows cash and unpaid games.

## Why

Some venues take reservations and payment outside the system and only want the cameras — the
process before booking was built (CR-027). Deploying just the API and the web client keeps the
setup small: no player app, no Google sign-in, no Xendit.

## Scope

**In**

- **Sidebar:** Dashboard, Venues, DGSports › Sessions. Nothing else (no Bookings, Open Play,
  Tournaments, Clubs, Payments, Users, Roles, Audit Trail). Account Settings stays in the account
  menu.
- **Court QR sign is back:** on a court's setup page (QR preview, Copy player link, Print sign,
  Issue new code), in the court list's ⋮ menu (Print QR sign, Copy player link), and the printable
  A5 sign.
- **Start a game page** (`/court/<code>`): venue and court, game time (5 min – 3 h, quick picks),
  optional name / phone / email, **Start game**. Records at once, stops by itself, is free, allows
  5 saves, then opens the game's page. If a game is on the court it says until when and doesn't
  start another; if the camera is offline it says so.
- **Venue page:** no booking link, booking rules or closures.
- **Dashboard:** no "Not paid yet", "Cash collected" or "Cash today" cards.
- **Sessions:** no Payment column or filter, no Bookings button, no payment row in a game's
  details; wording says games start from the court's QR sign or from **New game**.
- **New game in Sessions** (revision): when a player asks at the desk, staff start a game for a
  court — game time, optional name / phone / email, maximum saves (1–20). Records at once, free,
  ends by itself; then Pair a device opens as before CR-039. No "Free game" box: every game is free.
- **Player pages:** booking pages, My games, Profile, sign-in, the payment sandbox and the TV
  board are not routed (they go to the home page). The game, clip and stream pages stay.
- **Home page:** describes scan → start → play, watch, save → Google Drive. No Book a court.

- **No back office** (revision): `/backoffice` and `/api/v1/backoffice/*` are gone; `npm run
  db:setup` makes the company, its Owner, its one venue and the box enroll key (a private file the
  box on the same machine reads — no `ENROLL_KEY` / `VENUE_ID` in `edge/.env`).
- **One venue** (revision): Admin → Venues opens it directly; no Add venue or Delete venue.

**Out**

- The booking, payment, Open Play, tournament, club and player APIs stay in the code (unused,
  unreachable from this front end) so `main` can still be merged into this branch.
- `app/`, `web-app/` and `edge/` are not deployed in this edition and aren't changed.
- No database change.

## Acceptance criteria

- Signing in to Admin shows only Dashboard, Venues and DGSports › Sessions in the sidebar.
- A court's page has a QR sign section with Print and Copy link; the printed sign scans to the
  Start a game page.
- On the Start a game page, picking a game time and tapping Start game starts recording and opens
  the game's page; the game is Free with 5 saves and ends by itself at the end of the time.
- Scanning while a game is on says the court is busy until its end time and starts nothing.
- Issue new code makes the old printed sign stop working.
- In Sessions the game shows as started by Player (QR); there is no payment column or filter.
- In Sessions, New game starts recording on the chosen court at once; the game is Free and shows
  the staff member as who started it. A court that already has a game says so.
- The venue page shows courts only (no booking sections); the Dashboard shows no cash cards.
- Opening `/book`, `/me/games` or `/booking/...` lands on the home page.
- Opening `/backoffice` lands on the home page. On a fresh database, `npm run db:setup` with
  `OWNER_EMAIL`, `OWNER_PASSWORD` and `BOX_ENROLL_KEY` set lets the Owner sign in to Admin and the
  box enrol with `ENROLL_KEY` = `BOX_ENROLL_KEY`.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Admin: sidebar, Dashboard, Venue page, court setup (QR sign back), printable court sign (back), Sessions. Public: Start a game page (back), home page, booking/player routes removed. |
| Data | None. `courts.qrToken` and `recording_sessions.startedByPlayer` already exist. |
| API | Staff New game uses the existing `POST /api/v1/admin/sessions` (CR-039 kept it, always free). Added back: `POST /api/v1/public/courts/:qrToken/games` (CR-027, rate-limited by `RATE_LIMIT_PUBLIC_START_POINTS`, default 5/min per IP). `GET /public/courts/:qrToken` drops the booking fields. |
| Build / rollout | Deploy `back/` and `front/` from the `standalone` branch. No app or recorder-box change. Print and put up a QR sign per court. |
| Setup | `back/.env`: `COMPANY_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD`, `BOX_ENROLL_KEY` (new, standalone); `SUPERADMIN_*` unused. `db:data` re-applies them after the demo load. |
| Permissions | None new. Only the company Owner (or staff with the venues / clips permissions) is expected to sign in, since Users and Roles aren't in this edition. |
| Existing users | Different product edition, not a release of `main`; no changelog entry on `main`. |
| Size | L — a public endpoint and page restored, the court QR UI restored, several pages trimmed. |

## Open questions

- [ ] Users and Roles are hidden — is the Owner the only staff login, or should User Management
      come back later?

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-01 | Asked directly — branch `standalone`, three modules, court QR records the game, no booking or payment |
