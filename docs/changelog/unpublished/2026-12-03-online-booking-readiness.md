---
type: improved
impact: patch
audience: user
ref: CR-060
---

A venue's page in Admin now says whether players can book that venue online. If they can't, it
lists what's missing and how to fix it — for example, no prices yet, online booking turned off,
or online payment not set up for the company — so a venue that doesn't show in the DGSports app
is easy to sort out.

## Dev notes

- back/: `GET /admin/booking-settings/:venueId` returns `settings.onlineBooking: { ready, checks: [{ key, ok }] }` (`venueActive`, `bookingLink`, `activeCourt`, `openingHours`, `prices`, `onlinePayment`, `playerSignIn`) — the same rules as `GET /public/venues`; yes / no only. Test: `back/tests/booking-settings.test.js` ("online booking checks").
- front/: Admin → Setup → a venue → Booking rules, hours and prices shows the result; the online-payment item links to Payments for staff with payments read.
- No migration, no new setting.
