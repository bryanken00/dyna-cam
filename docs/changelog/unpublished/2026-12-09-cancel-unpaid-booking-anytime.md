---
type: improved
impact: minor
audience: user
ref: CR-063
---

Players can now cancel a booking they haven't paid for yet from its page at any time, even close to
the start, so the court is freed straight away. If a payment still comes through after cancelling,
it's refunded in full. Paid bookings and moving a booking keep the venue's cancellation deadline.

## Dev notes

- `back/`: `public/booking.controller.js` — `playerChanges()` offers `cancel` for a `Pending` +
  `Unpaid` booking after the cut-off and returns `unpaidHold` on the booking page; the cancel
  endpoint and `utils/bookings.js` `cancelBooking({ asPlayer })` skip the cut-off for it
  (new `isUnpaidHold()`). Tests in `tests/player-cancel-move.test.js`. No migration.
- `web-app/` and `front/`: booking page help text and cancel confirm box.
