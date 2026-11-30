# BUG-028 · Prices like ₱19.99 or ₱149.95 are refused as "more than 2 decimals"

> **Status:** Fixed · **Severity:** High · **Reported:** 2026-11-30 · **Reported by:** QA review round 2 (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

The API's "at most 2 decimals" check on money compares floating-point numbers, so it refuses ordinary peso amounts — 131,256 of the million amounts from ₱0.00 to ₱9,999.99, e.g. ₱1.10, ₱19.99, ₱149.95. Staff can't save such court or venue prices, Open Play fees or tournament fees, and players can't set such a hosted-session fee.

## Where

- **Page / screen / endpoint:** Admin → Booking settings (court rates), Venues (clip price), Open Play, Tournaments; player app → Host Open Play
- **Account / role:** staff with the module's write access; a hosting player
- **Environment:** all

## Steps to reproduce

1. Admin → a venue's Booking settings → set a rate's price per hour to 149.95 → Save.

## Expected

Saved.

## Actual

400 "Use at most 2 decimals".

## Root cause

`.refine((v) => Math.round(v * 100) === v * 100, …)` in
[open-play.validator.js:26](../../../back/server/src/validators/open-play.validator.js#L26) (and `:161`),
`back/server/src/validators/tournaments.validator.js:59`,
`back/server/src/validators/booking-settings.validator.js:71` and
`back/server/src/validators/venues.validator.js:24` — `149.95 * 100` is `14994.999999999998` in
floating point, so the equality fails. Mirrored client-side in `web-app/src/utils/openPlay.js:33`
(`hostedFeeProblem`, BUG-027). Pre-existing; found in QA round 2 and confirmed by running the check
over every amount.

## Resolution

One tolerant check, `atMostTwoDecimals()` in `back/server/src/validators/_helpers.js` (`|round(v·100) − v·100| < 1e-6`), now used by every money field (booking-settings, open-play ×2, tournaments, venues); the player app's hosted-fee check matches. Test: `back/tests/money-two-decimals.test.js` (every amount 0.00–9,999.99 accepted, a third decimal refused); `deleted-court-rates.test.js` saves a ₱149.95 rate.
