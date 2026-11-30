# BUG-030 · A deleted court's own rate (or closure) stops Booking settings from saving

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-11-30 · **Reported by:** QA review round 2 (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

After a court with its own price rate is deleted, saving the venue's Booking settings fails with "A rate is for a court that isn't at this venue", and the drawer shows that rate with a blank court so staff can't tell which one. A closure on a deleted court fails the same way ("Pick a court at this venue").

## Where

- **Page / screen / endpoint:** Admin → Venues → Booking settings · `PUT /admin/booking-settings/:venueId`; Closures
- **Account / role:** staff with Bookings write
- **Environment:** all

## Steps to reproduce

1. Give a court its own rate.
2. Delete that court.
3. Open the venue's Booking settings and Save.

## Expected

Saved; the deleted court's rate is gone (or clearly marked to remove).

## Actual

400 "A rate is for a court that isn't at this venue"; nothing saves.

## Root cause

Deleting a court only sets `courts.status = 'Deleted'`
(`back/server/src/controllers/v1/admin/courts.controller.js:645-655`); its `court_rates` stay Active.
The settings list joins rates to courts with no status filter
([booking-settings.controller.js:54-64](../../../back/server/src/controllers/v1/admin/booking-settings.controller.js#L54)), the drawer sends
the rate back, and the save check refuses a rate whose court isn't live (`:122-132`). Closures:
`closures.controller.js:34-37` lists them, the save refuses them (`:95-102`). Pre-existing; found
in QA round 2 (Admin) and confirmed in code.

## Resolution

Deleting a court retires its own rates and its closures in the same transaction (`courts.controller.js`); Booking settings and the closures list skip a deleted court's rows; migration `056_retire_deleted_court_rates_closures.sql` retires those left by courts deleted before. Test: `back/tests/deleted-court-rates.test.js`.
