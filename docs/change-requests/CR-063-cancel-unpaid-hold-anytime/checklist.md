# CR-063 · Cancel an unpaid booking any time — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered

## Build

- [x] API `public/booking.controller.js`: `playerChanges()` offers `cancel` for a `Pending` +
  `Unpaid` booking after the cut-off (and says so with `unpaidHold`); `changeRefusal()` skips the
  cut-off for that cancel
- [x] API `utils/bookings.js` `cancelBooking({ asPlayer })`: the locked cut-off check skips a
  booking still `Pending` + `Unpaid`
- [x] Tests in `back/tests/player-cancel-move.test.js`: an unpaid hold inside the cut-off shows
  and takes Cancel (Move still refused); a paid one inside the cut-off is still refused
- [x] `web-app/` booking page: help text for Cancel after the cut-off; the confirm box mentions the
  refund of a payment that still comes through
- [x] `front/` booking page: the same

## Acceptance

- [x] An unpaid booking inside the cut-off shows Cancel, and cancelling frees the court — API test 2026-12-14: an online booking waiting for payment inside the cut-off gets `actions.cancel`, the player's cancel succeeds, its checkout is closed, and the same court and hour then book at the desk; both booking pages show Cancel from `actions.cancel`
- [x] A paid booking inside the cut-off shows no Cancel ("call the venue") — API test: no `actions.cancel`, the cancel answers 409 "call the venue", booking stays Confirmed
- [x] A payment after the cancel is refunded automatically — API test 2026-12-14: the invoice paid after the player's cancel → webhook `REFUNDED`, payment `Refunded` for the full price through Xendit, booking stays Cancelled and Unpaid
- [x] Move still disappears after the cut-off — API test: no `actions.move` and move options answer 409 for an unpaid hold inside the cut-off

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes (787/790; the 3 link-preview failures (CR-058) fail on `main` too) — again 2026-12-14 after the acceptance tests: 793/796, the same 3
- [x] `cd web-app && npm run lint && npm run build` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] Changelog entry added (`ref: CR-063`)
- [x] Requester shown the result and signed off — bryanken00, 2026-12-14
- [x] `request.md` status set to `Done`
