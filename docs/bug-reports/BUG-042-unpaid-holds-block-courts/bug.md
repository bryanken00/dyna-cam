# BUG-042 · One player can keep a venue's courts blocked with unpaid holds

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI)
> **Fix checklist:** [fix.md](fix.md)
> **Source:** [system review 2026-12-03](../../system-review-2026-12-03.md) · [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md)

## Summary

Booking online makes `Pending` bookings that block their court time until the hold expires
(`onlineHoldMinutes`, default 15) — before anything is paid. Nothing limits how many unpaid holds
one player can have open, so a single signed-in account can keep a venue's whole day showing as
taken to every other player.

## Where

- **Page / screen / endpoint:** player app → a venue's booking page · `POST /api/v1/public/book/:bookingToken/bookings`
- **Account / role:** any signed-in player with a completed profile
- **Environment:** all

## Steps to reproduce

1. Sign in as a player and open a venue's booking page.
2. Pick every hour on every court for today (up to 96 slots) and tap Book; don't pay.
3. Repeat every few minutes (5 requests a minute per IP are allowed), with the same account.

## Expected

A player can hold a limited number of unpaid orders at a time (e.g. one), so abandoned or abusive
checkouts can't block other players.

## Actual

Every request creates another order of `Pending` holds. The courts show as taken until each hold
expires, and the player can re-create them indefinitely.

## Root cause

- The only limiter is per IP and runs **before** the player is known:
  [booking.controller.js:83-88](../../../back/server/src/controllers/v1/public/booking.controller.js#L83-L88)
  keys on `req.ip`, and it's mounted ahead of `requirePlayer`
  ([booking.controller.js:299-303](../../../back/server/src/controllers/v1/public/booking.controller.js#L299-L303)).
- One request may carry up to 96 slots
  ([public.validator.js:125](../../../back/server/src/validators/public.validator.js#L125)).
- The handler never counts the player's open `Pending` / `Unpaid` bookings before inserting new
  ones (it goes straight to building the order from `slots`).
- Holds are made for `onlineHoldMinutes` by `paymentTerms` / `onlineHoldUntil`
  ([bookings.js:171-192](../../../back/server/src/utils/bookings.js#L171-L192)), and since CR-048
  there is no last bookable date.

The same pattern was checked elsewhere: Open Play's join limiter keys on `playerId` and a player
holds at most one spot per session
([open-play.controller.js:70-75](../../../back/server/src/controllers/v1/player/open-play.controller.js#L70-L75));
tournament teams key on `playerId` too
([tournaments.controller.js:45-50](../../../back/server/src/controllers/v1/player/tournaments.controller.js#L45-L50)).
Neither caps open unpaid holds across sessions/divisions, but each hold only takes a spot, not a
court — lower risk, fixed in the same pass only if cheap.

## Resolution

Fixed 2026-12-03 on `fix/review-2026-12-03-security`:

1. `POST /public/book/:bookingToken/bookings` locks the player's row and refuses with 409
   `UNPAID_BOOKING` ("Finish paying your other booking first — or let it go — before booking
   again", `error.manageUrl` = that booking's page) while the player has any `Pending` / `Unpaid`
   booking whose hold hasn't expired, at any venue. Nothing is inserted. A paid or expired hold no
   longer counts. Staff pay links, Open Play and tournament entries aren't counted (decided).
2. A per-player limiter (`public-book-player:<playerId>`) runs after `requirePlayer`, next to the
   per-IP one.
3. `slots` is at most 24.

Tests: `back/tests/booking-orders.test.js` → "one unpaid order at a time (BUG-042)". Older tests that
booked twice as one player now use a player per booking or cancel the first.
