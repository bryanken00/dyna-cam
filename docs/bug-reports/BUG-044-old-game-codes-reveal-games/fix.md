# BUG-044 · Old game codes still hand out the game's page — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced on a database with a pre-CR-039 game — the test makes such a game (unpaid, then Free with its code kept)
- [x] Root cause confirmed and written in bug.md

## Fix

- [x] Decide (PLAN-011 open question): retire Find a game, or keep it only for games still running — retired
- [x] New migration (next free number — never edit 042): `UPDATE recording_sessions SET payCode = NULL WHERE paymentStatus <> 'Unpaid' AND payCode IS NOT NULL` (and the same for `clips` if their codes resolve anywhere public) — `059_clear_old_game_codes.sql`; games with a recorded payment keep theirs; clips unaffected (no public lookup)
- [x] `GET /public/games/:payCode`: if kept, return 404 for any game that isn't `Waiting` / `Recording`, and never return `shareUrl` for a game that has ended; if retired, return 410 with a message the app can show — retired: 410
- [x] App: remove or hide Find a game on the session device if retired (needs an app release — note in the changelog entry) — removed; JS-only, OTA

## Check nothing else broke

- [x] Admin → Sessions search by code (`sessions.controller.js:264`) still works for games that keep a code — tested on a paid game after the migration
- [x] Payments page lookups by code (clips) unaffected — Take payment was removed by CR-046; the Payments list keeps game codes

## Tests

- [x] API test: an old Free game's code → 404 (or 410), no `shareUrl` — 410 with nothing about the game
- [x] API test: a `Deleted` / `Cancelled` game's code → 404 and the row unchanged — games have no Deleted status — a cancelled game's code gets the same 410, and the migration clears it

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] Migration applied, or noted as pending for deploy — pending: `npm run db:migrate` on deploy (`059_clear_old_game_codes.sql`)
- [x] App bundles (`cd app && npx expo-doctor@latest && npx expo export --platform android --clear`) if the app changed — `expo export` bundles; `expo-doctor` reports only 6 packages behind their SDK 58 pins, as before this change
- [x] Changelog entry added (`type: fixed`, `ref: BUG-044`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
