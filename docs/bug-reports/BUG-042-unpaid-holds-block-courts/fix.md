# BUG-042 · One player can keep a venue's courts blocked with unpaid holds — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced locally: two orders of unpaid holds by the same player, back to back — 26 existing tests booked twice as one player while the first was unpaid; all were refused once the check went in
- [x] Root cause confirmed and written in bug.md — no per-player check in the create route; the only limiter was per IP

## Fix

- [x] `POST /public/book/:bookingToken/bookings`: before inserting, count the player's open orders (`bookings.playerId = ? AND status = 'Pending' AND paymentStatus = 'Unpaid' AND holdExpiresAt > now`); refuse with 409 `UNPAID_BOOKING` and a clear message ("Finish paying your other booking first", with its link) when the player has **any** open unpaid order, at any venue — **decided 2026-12-03 (owner): all must be paid before booking again**, so the cap is 1 overall, not configurable
- [x] Move `createBookingLimiter` after `requirePlayer` and key it on `req.player.playerId` (keep a per-IP limiter as well)
- [x] Lower the `slots` maximum in `publicBookingSchema` to 24 (a full day on two courts; default taken 2026-12-03)
- [x] Open Play spots and tournament entries: not part of this cap (they hold a spot, not a court) — decided 2026-12-03; revisit if abused

## Check nothing else broke

- [x] A paid or expired order no longer counts toward the cap
- [x] Staff pay links (`payment: "Hold"`) made at the desk are not affected — made through Admin, not this route
- [x] Multi-court orders (CR-047) still book in one request

## Tests

- [x] API test: a second unpaid order by the same player → 409, nothing inserted; after the first expires or is paid → allowed
- [x] API test: the limiter keys on the player (two players behind one IP both book) — "another player can book" — same test client IP

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-042`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
