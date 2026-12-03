# BUG-042 · One player can keep a venue's courts blocked with unpaid holds — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced locally: two orders of unpaid holds by the same player, back to back
- [ ] Root cause confirmed and written in bug.md

## Fix

- [ ] `POST /public/book/:bookingToken/bookings`: before inserting, count the player's open orders (`bookings.playerId = ? AND status = 'Pending' AND paymentStatus = 'Unpaid' AND holdExpiresAt > now`); refuse with 409 and a clear message ("Finish paying your other booking first", with its link) when the cap is reached — cap from an env var, default 1 open order
- [ ] Move `createBookingLimiter` after `requirePlayer` and key it on `req.player.playerId` (keep a per-IP limiter as well)
- [ ] Lower the `slots` maximum in `publicBookingSchema` to a realistic number (e.g. 24) — agree the number under Open questions in PLAN-011
- [ ] Decide whether a player's open Open Play spots / tournament team holds need the same cap (record the decision here)

## Check nothing else broke

- [ ] A paid or expired order no longer counts toward the cap
- [ ] Staff pay links (`payment: "Hold"`) made at the desk are not affected
- [ ] Multi-court orders (CR-047) still book in one request

## Tests

- [ ] API test: a second unpaid order by the same player → 409, nothing inserted; after the first expires or is paid → allowed
- [ ] API test: the limiter keys on the player (two players behind one IP both book)

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-042`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
