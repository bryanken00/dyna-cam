# CR-060 · Venue booking settings: say what's stopping online booking — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered

## Build

- [x] API: `GET /admin/booking-settings/:venueId` returns `onlineBooking: { ready, checks }` — the same rules as `GET /public/venues` (`venuePaysOnline`, `playerSignInConfigured`); test: no payment → not ready with `onlinePayment` false; sandbox on + link + court + hours + prices → ready; link off → `bookingLink` false
- [x] Admin `BookingRulesSection.jsx`: ready / not-ready box with each missing item and its fix; Payments link only with payments read

## Acceptance

- [ ] No Xendit and no sandbox → "can't book online", online payment named — API test passes; to see in Admin
- [ ] Each other missing item shows, and goes once fixed — API test (link, Inactive, court, hours, prices); to see in Admin
- [x] Everything in place → "Players can book this venue online" — browser 2026-12-03: the dev venue's Booking rules card shows "Players can book this venue online — It's listed in the DGSports app."
- [ ] Without the Payments permission the fix is text, not a link

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes — 712 tests
- [x] `cd front && npm run lint && npm run build` passes — no new warnings (the 9 are older)
- [x] Changelog entry added (`ref: CR-060`) — `2026-12-03-online-booking-readiness.md`
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
