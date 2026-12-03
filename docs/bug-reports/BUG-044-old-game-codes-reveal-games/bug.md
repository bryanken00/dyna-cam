# BUG-044 · Old game codes still hand out the game's page

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI)
> **Fix checklist:** [fix.md](fix.md)
> **Source:** [system review 2026-12-03](../../system-review-2026-12-03.md) · [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md)

## Summary

Games made before CR-039 kept their 6-character pay code after migration 042 made them `Free`.
Find a game (`GET /public/games/:payCode`) now returns the share link of any such game, of any
age, to whoever guesses its code. The share link opens the game's Drive video and its public
controls (End game / resume, delete saves, the player's own stream — CR-028).

## Where

- **Page / screen / endpoint:** `GET /api/v1/public/games/:payCode` (used by the app's Find a game sheet on the session device)
- **Account / role:** no login
- **Environment:** any database that had games before CR-039

## Steps to reproduce

1. Take a game created before CR-039 that had a pay code (now `paymentStatus = 'Free'`).
2. Call `GET /api/v1/public/games/<its code>`.

## Expected

A code that no longer gates a payment reveals nothing; ideally old codes no longer resolve.

## Actual

The reply has `paid: true` and `shareUrl` for the game.

## Root cause

- Migration [042_no_counter_payments.sql](../../../back/database/migrations/042_no_counter_payments.sql)
  set `paymentStatus = 'Free'` on every `Unpaid` game but left `payCode` in place.
- The lookup matches any non-cancelled game by code and returns `shareUrl` whenever the game is
  unlocked ([public.controller.js:396-436](../../../back/server/src/controllers/v1/public/public.controller.js#L396-L436)).
- The only protection is 10 tries a minute per IP
  ([public.controller.js:59-66](../../../back/server/src/controllers/v1/public/public.controller.js#L59-L66));
  with BUG-043's IP bypass the 31⁶ code space is the only barrier, and every old game is a target.
- New games get no code (CR-039: `free` games insert `payCode = NULL`,
  [sessions.controller.js:441](../../../back/server/src/controllers/v1/admin/sessions.controller.js#L441),
  [gameStart.js:77](../../../back/server/src/utils/gameStart.js#L77)), so the endpoint now only
  serves old games. It is still called by the app's Find a game sheet
  (`app/src/Screens/Device/Pair/useFindGameSheet.js`).

## Resolution

Fixed 2026-12-03 on `fix/review-2026-12-03-security`. **Decided 2026-12-03: Find a game is retired.**

1. `GET /public/games/:payCode` looks nothing up and always answers 410 `FIND_GAME_RETIRED`
   ("Find a game is gone — open your game from your booking's page or the link you were sent"), so
   an older app shows that. Its limiter, `RATE_LIMIT_FIND_GAME_POINTS` and `gameCodeParamsSchema`
   are gone.
2. Migration `059_clear_old_game_codes.sql` clears the code of every game that isn't `Unpaid` and
   has no recorded payment. A game with a payment keeps its code: it is the reference shown on that
   payment in Admin → Payments, and Admin → Sessions still finds it by code. Clip codes never
   resolved publicly and are left alone.
3. The app's Pair screen no longer has Find a game (`FindGameSheet`, `useFindGameSheet`,
   `findGameApi`, `useFindGame`, `demoFindGame` removed) — JavaScript only, an over-the-air update.

Tests: `back/tests/session-payments.test.js` (410 for any code, paid or cancelled; the migration
on unpaid / free / paid / cancelled games).
