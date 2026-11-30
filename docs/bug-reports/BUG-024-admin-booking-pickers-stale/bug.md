# BUG-024 · Admin booking pickers stay stale after court, venue and refund changes

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

After staff add, change or delete a court or venue, the Bookings and Payments pickers keep the old lists for up to 5 minutes; a new court's free hour opens New booking with "Pick a court", and a deleted venue stays pickable and errors. A hand-marked refund also leaves the booking showing "Refund failed".

## Where

- **Page / screen / endpoint:** Admin → Setup (Venues, Courts) → Bookings day grid / New booking; Payments → Mark repaid
- **Account / role:** staff with Setup and Bookings access
- **Environment:** all

## Steps to reproduce

1. Add a court to a venue in Setup.
2. Go to Bookings for that venue and click the new court's free hour.

## Expected

New booking opens with that court picked.

## Actual

"Pick a court" — the court isn't in the drawer's list until the cache expires or the page reloads.

## Root cause

Court and venue mutations invalidate only `["courts"]`, `["venues"]` and `["clips", …]`
([courts.js:68-70](../../../front/src/services/requests/admin/courts.js#L68), `:87-88`, `:155-157`;
[venues.js:46-49](../../../front/src/services/requests/admin/venues.js#L46), `:65-68`, `:84-86`), never
`["bookings","options"]`, `["bookingSettings", venueId]` (its `data.courts` feeds the closure and
rate pickers) or `["payments","options"]`. `useRefundPayment`
(`front/src/services/requests/admin/payments.js:41-46`) doesn't invalidate `["bookings"]`, and closure
create/update (which can refund) don't invalidate `["payments"]` (`closures.js`).

## Resolution

Court and venue create / update / delete also refresh `["bookings","options"]`, `["bookingSettings"]` and `["payments","options"]`; refunds refresh `["bookings"]`; closures refresh `["payments"]`.
