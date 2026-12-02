---
type: added
impact: major
audience: user
ref: CR-053
---

Standalone edition: staff see only Dashboard, Venues and Sessions, and there is no booking or
payment anywhere. Each court has a printable QR sign again — players scan it, pick how long
they'll play and tap Start game, and the whole game is recorded for free with up to 5 saves. Staff
can also start a game from Sessions with New game when a player asks at the desk. There is no back
office: setup creates the company, its Owner, its one venue and the recorder box's key, and the
recorder box on the same machine connects by itself — nothing to copy into its settings. Venues
opens your venue's courts directly.

## Dev notes

- Branch `standalone` only — deploy `back/` and `front/` from it; not for `main`. `app/`, `web-app/` and `edge/` are unchanged and not part of this edition.
- back/: `POST /api/v1/public/courts/:qrToken/games` restored (CR-027 behaviour: free game, 5 saves, `startedByPlayer = 1`); `GET /public/courts/:qrToken` no longer returns `booking` / `bookingToken`.
- back/: optional `.env` `RATE_LIMIT_PUBLIC_START_POINTS` (default 5 starts per IP per minute).
- front/: sidebar trimmed to Dashboard, Venues, DGSports › Sessions; court QR sign section, ⋮ Print QR sign / Copy player link and the printable sign (`/admin/setup/courts/:courtId/print`) restored; `/court/:qrToken` is the Start a game page; booking, My games, sign-in, payment sandbox and TV board routes removed (they go to `/`).
- front/: Sessions → New game is back (CR-039 had removed it): `SessionFormDrawer` without the Free game box, `createSessionApi` / `useCreateSession` on the existing `POST /api/v1/admin/sessions` (always free).
- back/: no back office — `/api/v1/backoffice/*` not mounted; `npm run db:setup` (and `db:data`, `db:standalone`) makes the company + Owner + one venue from `COMPANY_NAME` / `OWNER_EMAIL` / `OWNER_PASSWORD` / `VENUE_NAME` (only when missing; no forced password change) and the box enroll key in `back/.box-enroll-key` (0600, git-ignored; `BOX_ENROLL_KEY_FILE` moves it). `/pair/enroll` without `venueId` → the key's company's only Active venue (several → 400, none → 409 `NO_VENUE`). `SUPERADMIN_*` unused; no super admin is created.
- edge/: `ENROLL_KEY` and `VENUE_ID` optional — without `ENROLL_KEY` the box reads `../back/.box-enroll-key` (`ENROLL_KEY_FILE` moves it) and sends no venue; 409 `NO_VENUE` retries every 5 min. Run the box as the user that ran `db:setup`.
- front/: Venues opens the only venue (no New venue / Delete venue; no back link on the venue page).
- front/: `/backoffice` not routed (goes to `/`).
- dev: each part's git-ignored `.env.standalone`; root `npm run dev` (`scripts/dev-standalone.mjs`) runs back + front + edge on them. edge/ now reads the file named by `DOTENV_CONFIG_PATH` (default `.env`).
- No migration. Print and put up a QR sign for every court after deploying.
