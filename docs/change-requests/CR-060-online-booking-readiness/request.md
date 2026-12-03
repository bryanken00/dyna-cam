# CR-060 · Venue booking settings: say what's stopping online booking

> **Status:** In progress (built 2026-12-03 on `cr/review-2026-12-03-player`; to be seen in Admin and signed off) · **Requested:** 2026-12-03 · **Requested by:** bryanken00, DGSI · **Size:** S
> **Checklist:** [checklist.md](checklist.md) · **Related:** PLAN-003 (court booking), CR-030 (the `/book` directory), PLAN-008 phase C (each company's own Xendit), CR-046 (pay online to reserve)

## Requested change

On a venue's page in Admin, the **Booking rules, hours and prices** card shows whether players
can book this venue online. If they can't, it lists what's missing, with how to fix each item.

## Today

- A venue is listed on the player app's Discover, and its booking page takes bookings, only when
  all of these are true: the venue is Active, online booking is on (it has a booking link), it
  has an Active court, it has opening hours and prices covering them, its company can take online
  payment (its own Xendit keys, the `.env` keys for the default company, or the payment sandbox),
  and player sign-in with Google is set up on the server.
- The card shows the rules, hours and prices, and warns about open hours with no price. It says
  nothing about the rest. A venue with everything set up on this card can still be missing from
  Discover, which shows only "No venues take online bookings yet — ask your venue's front desk"
  (found 2026-12-03: the default company had no Xendit keys and the sandbox was off).

## Why

Staff set up a venue, see nothing on Discover, and have no way to tell why from Admin.

## Scope

**In**

- API: the booking settings reply (`GET /admin/booking-settings/:venueId`) adds
  `onlineBooking: { ready, checks: [{ key, ok }] }`. Keys: `venueActive`, `bookingLink`,
  `activeCourt`, `openingHours`, `prices`, `onlinePayment`, `playerSignIn`. Only yes/no — no keys,
  no account details.
- Admin card: a box at the top. Ready → "Players can book this venue online" (green tick). Not
  ready → "Players can't book this venue online yet", then each missing item with its fix, e.g.
  "Online payment isn't set up for your company — add your Xendit keys in Payments → Online
  payment" (a link for staff who can open Payments).

**Out**

- Changing the player app's empty Discover message.
- Checking that the Xendit keys actually work (Payments → Online payment already does that).

## Acceptance criteria

- With no Xendit keys and the sandbox off, the card says players can't book online and names
  online payment as the reason.
- Turning the booking link off, or having no Active court, no opening hours or no prices, adds
  that item; fixing it removes it.
- With everything in place the card says players can book online.
- Staff without the Payments permission see the fix as text, not a link they can't open.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Admin → Setup → a venue → Booking rules, hours and prices |
| Data | No migration. One new field in the booking settings reply. |
| Permissions | None new (bookings read, as today). The Payments link shows only with payments read. |
| Existing users | Not breaking. |
| Size | S |

## Open questions

None.

## Approval

- 2026-12-03 — requested and approved by bryanken00 in conversation.

## Revisions

- 2026-12-03 — created.
