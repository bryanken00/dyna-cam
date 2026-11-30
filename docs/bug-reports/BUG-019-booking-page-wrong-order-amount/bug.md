# BUG-019 · A multi-court booking's page shows one court's price but checkout charges the whole order

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

For a booking that's part of a multi-court order, the booking page says "Pay ₱500 now" while Xendit asks for the whole order (e.g. ₱1,000), and letting the hold run out releases every court in the order.

## Where

- **Page / screen / endpoint:** player app → `/booking/:manageToken` (Pending, unpaid) · `GET /api/v1/public/bookings/:manageToken`, `POST …/pay`
- **Account / role:** a signed-in player who booked 2+ courts in one checkout
- **Environment:** all

## Steps to reproduce

1. Book 2 courts in one checkout; close Xendit without paying.
2. Open the first booking's link from the email.
3. Read the pay button, then tap it.

## Expected

The page shows the order total and says the other courts are part of the same payment.

## Actual

"Pay ₱500 now" / "Pay again — ₱500"; Xendit asks ₱1,000.

## Root cause

[index.jsx:204](../../../web-app/src/pages/Public/Booking/index.jsx#L204) and `:234` print `booking.price` (this booking
only). `POST /bookings/:manageToken/pay` → `resumeCheckout`
([bookingPayments.js:268-306](../../../back/server/src/utils/bookingPayments.js#L268)) opens the order's checkout, whose
amount is every unpaid booking in the order (`:220`). `BOOKING_PAGE_SELECT`
(`back/server/src/controllers/v1/public/booking.controller.js:558`) has no `orderId` and the reply
has no order total, so the page can't know.

## Resolution

`GET /public/bookings/:manageToken` returns `order` (total and courts, no IDs) while a booking is unpaid with others; both booking pages show the order total on Pay / Pay again and list its courts. Test in `back/tests/booking-orders.test.js`.
