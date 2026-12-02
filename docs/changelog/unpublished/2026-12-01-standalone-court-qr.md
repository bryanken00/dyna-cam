---
type: added
impact: major
audience: user
ref: CR-053
---

Standalone edition: staff see only Dashboard, Venues and Sessions, and there is no booking or
payment anywhere. Each court has a printable QR sign again — players scan it, type how long
they'll play and their email (where the video link goes) and tap Start game, and the whole game is
recorded for free (up to 12 hours) with up to 15 saves; it ends by itself when that time is up. Staff can also start a
game from Sessions with New game when a player asks at the desk; there's no device to pair. There is no back
office: setup creates the company, its Owner, its one venue and the recorder box's key, and the
recorder box on the same machine connects by itself — nothing to copy into its settings. Venues
opens your venue's courts directly.

## Dev notes

- Branch `standalone` only — deploy `back/` and `front/` from it; not for `main`. `app/`, `web-app/` and `edge/` are unchanged and not part of this edition.
- back/: `POST /api/v1/public/courts/:qrToken/games` restored (CR-027 behaviour: free game, `startedByPlayer = 1`; 15 saves — `PLAYER_MAX_CAPTURES`, was 5); `GET /public/courts/:qrToken` no longer returns `booking` / `bookingToken`.
- back/: optional `.env` `RATE_LIMIT_PUBLIC_START_POINTS` (default 5 starts per IP per minute).
- front/: sidebar trimmed to Dashboard, Venues, DGSports › Sessions; court QR sign section, ⋮ Print QR sign / Copy player link and the printable sign (`/admin/setup/courts/:courtId/print`) restored; `/court/:qrToken` is the Start a game page; booking, My games, sign-in, payment sandbox and TV board routes removed (they go to `/`).
- front/: Sessions → New game is back (CR-039 had removed it): `SessionFormDrawer` without the Free game box, `createSessionApi` / `useCreateSession` on the existing `POST /api/v1/admin/sessions` (always free).
- back/: no back office — `/api/v1/backoffice/*` not mounted; `npm run db:setup` (and `db:data`, `db:standalone`) makes the company + Owner + one venue from `COMPANY_NAME` / `OWNER_EMAIL` / `OWNER_PASSWORD` / `VENUE_NAME` (only when missing; no forced password change) and the box enroll key in `back/.box-enroll-key` (0600, git-ignored; `BOX_ENROLL_KEY_FILE` moves it). `/pair/enroll` without `venueId` → the key's company's only Active venue (several → 400, none → 409 `NO_VENUE`). `SUPERADMIN_*` unused; no super admin is created.
- edge/: `ENROLL_KEY` and `VENUE_ID` optional — without `ENROLL_KEY` the box reads `../back/.box-enroll-key` (`ENROLL_KEY_FILE` moves it) and sends no venue; 409 `NO_VENUE` retries every 5 min. Run the box as the user that ran `db:setup`.
- front/: Venues opens the only venue (no New venue / Delete venue; no back link on the venue page).
- front/: `/backoffice` not routed (goes to `/`).
- dev: each part's git-ignored `.env.standalone`; root `npm run dev` (`scripts/dev-standalone.mjs`) runs back + front + edge on them. edge/ now reads the file named by `DOTENV_CONFIG_PATH` (default `.env`).
- front/: the Start a game page has no game-time preset buttons, no Name / Phone fields and no top bar (shorter on phones); Email is required; the hint says the game ends automatically when its time is up.
- front/: Sessions → New game's Maximum saves defaults to 15 (was 5).
- front/: Sessions has no pairing — no Pair a device in the ⋮ menu, no device count under the status, no devices section in the detail sheet, New game doesn't go on to pairing (`PairDeviceFormModal`, `SessionDevices`, `DevicesCount`, `PairingKeyDialog` left unused; `/api/v1/pair/*` and `/app/*` unchanged).
- back/ + front/: a game time is 5 min – 12 h (was 3 h) on the court QR and New game; Add time caps a game at 12 h in all (`GAME_MAX_TOTAL_MINUTES` 720, was 360).
- back/: `POST /public/courts/:qrToken/games` requires `email` (400 without a valid one); `playerName` / `phone` still accepted, optional.
- No migration. Print and put up a QR sign for every court after deploying.
