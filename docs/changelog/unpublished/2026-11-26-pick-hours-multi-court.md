---
type: improved
impact: minor
audience: user
ref: CR-047
---

Booking a court is quicker: there's no "How long" any more — players tap the hours they want, on
any courts, and pay for everything in one go. Hours next to each other on a court are one game; a
gap makes a separate game. Two courts booked together are paid once and get one confirmation email,
and each booking can still be cancelled or moved on its own (only its share is refunded). The hour
that's already running can now be booked too, during its first half, at the full price. There's
no longest booking any more: players can book as many hours as they like, up to closing time (up
to 24 hours in one go), and the Longest booking setting is gone from the venue's booking settings.
A player with a booking still waiting for payment pays for it, or lets it lapse, before booking
again: every venue's booking page shows it at the top with a Pay button, and on Play it shows
"Pay ₱… by …" with the time left — one tap reopens the payment for everything booked together.
Hours picked on one day stay picked while you look at another day, and reloading the page warns
before it clears them. On a phone the dates have more room, picked hours and the picked day are filled in, and a bar above the tabs
keeps the number of games and the total in view, with Review to jump to the booking details.

## Dev notes

- back/: run `npm run db:migrate` — `043_booking_orders.sql` adds `booking_orders`,
  `bookings.orderId`, and makes `payments` unique on (providerRef, bookingId) instead of providerRef.
- back/: `POST /public/book/:bookingToken/bookings` takes `{ date, slots: [{ courtKey, startTime }] }`
  (the old `courtKey/startTime/durationMinutes` still works) and replies with `bookings` and `total`.
  Several bookings make an order paid by one Xendit invoice `order-<orderCode>`; settlement confirms
  each (one payment row each) and refunds per booking. `GET …/availability` defaults to one-hour slots
  and includes the running hour (`now: true`) during its first 30 minutes.
- back/: Admin booking detail returns `paidTogether`.
- back/: `maxBookingMinutes` is no longer checked, saved or returned by Booking settings (a sent
  value is ignored); online bookings are limited only by opening hours. The column stays, unused.
- front/: `/book/…` multi-pick picker and summary; Admin booking detail "Paid together with";
  Booking settings drops Longest booking.
- app/, edge/: no change.
- BUG-019 (fixed before release): a booking's page shows the whole order's total on Pay / Pay again and lists the order's courts (`GET /public/bookings/:manageToken` returns `order`: total and courts, no IDs, while the booking is unpaid with others). Test: `back/tests/booking-orders.test.js`.
- BUG-042 (fixed before release): a player with any unpaid, unexpired booking (any venue) gets 409 `UNPAID_BOOKING` with `error.manageUrl` from `POST /public/book/:bookingToken/bookings` — checked with the player row locked, so two quick requests can't both pass; `slots` is at most 24; the create limiter counts per player (`public-book-player:<playerId>`) as well as per IP. Staff pay links, Open Play and tournament entries aren't counted. Tests: `back/tests/booking-orders.test.js` ("one unpaid order at a time").
- CR-057 (before release): back/: new `GET /player/bookings/open-hold` (the signed-in player's unpaid, unexpired booking at any venue: venue name, start, page link, order total, pay-by; no IDs) and `pay` (`total`, `payBy`, `bookings`, `manageToken`) on each unpaid upcoming booking in `GET /player/games` (`utils/players.js` `openHold`, `payView`). web-app/: `components/player/PayHoldButton.jsx` (Pay ₱X by h:mm + countdown, reopens the order's invoice through `/public/bookings/:manageToken/pay`) on Play and in a banner on Book; Book's phone bar (`md:hidden`, above the tab bar, hidden once its total row is on screen above the tab bar); `PickChip` filled + tick when picked; 44 px Clear, bell, account picture; tab labels 12.5 px. Tests: `back/tests/booking-orders.test.js` ("pay by h:mm on Play and the Book page").
- CR-057 (date strip): web-app/ `BookingDatePicker.jsx` (Book and Move) — week arrows beside Calendar, days ≥ 38 px (scrolls below ~340 px), picked day filled (`PickChip` `strong`, new `tick` prop).
