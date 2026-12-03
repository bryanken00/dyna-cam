# BUG-044 · Old game codes still hand out the game's page — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced on a database with a pre-CR-039 game
- [ ] Root cause confirmed and written in bug.md

## Fix

- [ ] Decide (PLAN-011 open question): retire Find a game, or keep it only for games still running
- [ ] New migration (next free number — never edit 042): `UPDATE recording_sessions SET payCode = NULL WHERE paymentStatus <> 'Unpaid' AND payCode IS NOT NULL` (and the same for `clips` if their codes resolve anywhere public)
- [ ] `GET /public/games/:payCode`: if kept, return 404 for any game that isn't `Waiting` / `Recording`, and never return `shareUrl` for a game that has ended; if retired, return 410 with a message the app can show
- [ ] App: remove or hide Find a game on the session device if retired (needs an app release — note in the changelog entry)

## Check nothing else broke

- [ ] Admin → Sessions search by code (`sessions.controller.js:264`) still works for games that keep a code
- [ ] Payments page lookups by code (clips) unaffected

## Tests

- [ ] API test: an old Free game's code → 404 (or 410), no `shareUrl`
- [ ] API test: a `Deleted` / `Cancelled` game's code → 404 and the row unchanged

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] Migration applied, or noted as pending for deploy
- [ ] App bundles (`cd app && npx expo-doctor@latest && npx expo export --platform android --clear`) if the app changed
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-044`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
