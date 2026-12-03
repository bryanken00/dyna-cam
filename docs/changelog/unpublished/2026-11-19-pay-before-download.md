---
type: improved
impact: major
audience: user
ref: CR-015
---

Players now pay at the front desk before they get a game's videos. The courtside device shows a
game code instead of the download QR, and the game's page shows "Pay at the front desk" with that
code. Staff type that code into Take payment on the Payments page (or open the game in Sessions
and tap Record payment) and enter the amount; the QR then appears
on the device and the page plays and downloads. A refund on the Payments page locks the game again.
Staff can tick "Free game" when creating a game to skip payment, and games recorded before
this update stay open.

## Dev notes

- back/: run `npm run db:migrate` (migration `021_session_payments.sql`: game payment status and
  code, `payments.sessionId`; existing games become Free). The API errors on games until it runs.
- back/: `POST /admin/payments` takes `{ sessionId, amount, note? }` (Payments permission);
  BUG-044 retired Find a game before release: `GET /public/games/:payCode` answers 410
  `FIND_GAME_RETIRED` (`RATE_LIMIT_FIND_GAME_POINTS` is no longer read).
- back/: `/app/session` and pairing return `shareUrl: null` and `payment { status, payCode }` while
  a game is unpaid. An older app shows a loading spinner instead of the QR until it's paid —
  update the courtside devices.
- app/: JS-only update (no new native module); front/: deploy with the API.
- Staff who take game payments need the Payments permission (write) on their role.
- BUG-044 (fixed before release): back/: run `npm run db:migrate` — `059_clear_old_game_codes.sql` clears the code of every game that isn't Unpaid and has no recorded payment (a paid game keeps its code for Admin → Payments). app/: Find a game is gone from the Pair screen — JavaScript only, ships as an over-the-air update; an older app gets "Find a game is gone…" from the API. Tests: `back/tests/session-payments.test.js`.
