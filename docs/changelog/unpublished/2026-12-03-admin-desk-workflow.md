---
type: improved
impact: minor
audience: user
ref: CR-059
---

The Admin portal is quicker to work in at the desk. Bookings remembers your venue, date and view
when you reload, go back or share the link. Signing in takes you to the page you were opening.
Payments can be searched by booking code, player name or email. Clubs can be searched, filtered
by venue and paged. Tournaments can be filtered by venue. On a tablet, small buttons such as the
row "⋮" menu are easier to tap. Picking a city in the venue form no longer downloads a large file.
A name with "&" in it shows exactly as it was typed.

## Dev notes

- back/: `GET /admin/payments` takes `search`: any payment's code (booking, game, clip, Open Play spot or team; spaces and case ignored), or the player / team name or email. `GET /admin/clubs` takes `page`, `pageSize`, `venueId`, `search` and returns `pagination`. `GET /admin/tournaments` takes `venueId`. New `GET /admin/address/barangays?city=<citymunCode>` (`venues` list read) → `{ barangays: [{ code, name }] }`, read from `back/server/data/address/refbrgy.json` (moved from `front/src/assets/address/`). All company-scoped. Tests: `back/tests/admin-desk-lists.test.js`.
- front/: Bookings keeps `view`, `venue` and `date` in the address (last venue also in localStorage `dg-bookings-venue`). `<Auth>` passes `state.from`, and sign-in returns there (same area only: `/admin/…` or `/backoffice/…`). Icon `<Button>` sizes get a 44 px hit area on `pointer: coarse`. `decodeHTML` decodes once (also in `web-app/`). `chunkSizeWarningLimit` 1000 → 600. Unused `assets/address/index.js`, `countries.json` and `utils/address.js` removed.
- No migration, no new setting.
