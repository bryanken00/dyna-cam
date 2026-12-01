---
type: added
impact: major
audience: user
ref: CR-053
---

Standalone edition: staff see only Dashboard, Venues and Sessions, and there is no booking or
payment anywhere. Each court has a printable QR sign again — players scan it, pick how long
they'll play and tap Start game, and the whole game is recorded for free with up to 5 saves.

## Dev notes

- Branch `standalone` only — deploy `back/` and `front/` from it; not for `main`. `app/`, `web-app/` and `edge/` are unchanged and not part of this edition.
- back/: `POST /api/v1/public/courts/:qrToken/games` restored (CR-027 behaviour: free game, 5 saves, `startedByPlayer = 1`); `GET /public/courts/:qrToken` no longer returns `booking` / `bookingToken`.
- back/: optional `.env` `RATE_LIMIT_PUBLIC_START_POINTS` (default 5 starts per IP per minute).
- front/: sidebar trimmed to Dashboard, Venues, DGSports › Sessions; court QR sign section, ⋮ Print QR sign / Copy player link and the printable sign (`/admin/setup/courts/:courtId/print`) restored; `/court/:qrToken` is the Start a game page; booking, My games, sign-in, payment sandbox and TV board routes removed (they go to `/`).
- No migration. Print and put up a QR sign for every court after deploying.
