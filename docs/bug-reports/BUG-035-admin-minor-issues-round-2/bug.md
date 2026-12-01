# BUG-035 · Admin portal: minor issues found in QA round 2

> **Status:** Fixed · **Severity:** Low · **Reported:** 2026-11-30 · **Reported by:** QA review round 2 (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

Low-severity Admin and back-office issues from the second QA round (2026-11-30), grouped so each can be ticked off on its own. All pre-existing; each traced in code by the QA pass.

## Where

- **Page / screen / endpoint:** Admin portal (`front/src/pages/Admin/**`), back office
- **Environment:** all

## Steps to reproduce / Root cause

Each item names what's wrong and the code behind it.

1. **Search longer than 100 characters replaces the page with an error.** Sessions, Venues, back-office Companies: the API's `search: max(100)` 400s and the page's `if (error)` drops the search box — add `maxLength={100}` to `SearchInput` and keep the toolbar on error
2. **Open Play / Tournaments / Clubs pickers stale after court or venue changes.** `invalidatePickers` (BUG-024) misses `["openPlay","options"]`, `["tournaments","options"]`, `["clubs","options"]`
3. **Refunds from Open Play / Tournaments don't refresh Payments (and the reverse).** `requests/admin/tournaments.js:10-19`, `openPlay.js:29-40` refresh only their own keys; `useRefundPayment` misses `["openPlay"]` / `["tournaments"]`
4. **Move booking loses its quote for bookings longer than 6 hours.** `MoveBookingFormModal.jsx:85-90` asks with the full length; the quote validator caps at 360 min (`bookings.validator.js:114`) while online bookings go to 1440 — raise the cap to match
5. **Deleting a closure / saving booking settings doesn't refresh the day grid.** `useDeleteClosure` (`closures.js:77-84`) and `useUpdateBookingSettings` (`bookingSettings.js:29-31`) miss `["bookings"]`
6. **Bookings counts its default "from today" as an active filter.** `Bookings/hooks.jsx:52,360`; Clear all then shows the oldest bookings first
7. **"Pair a device" hidden for a Waiting game in the session detail.** `SessionDevices.jsx:44` `pairable` lacks `Waiting` (the list hook and the API include it)
8. **"Send to Drive" on one video offered when the court's Drive isn't connected.** `SessionDetailSheet.jsx` `WholeVideoRow`; the API's per-video retry has no Drive check — hide it / check like `/drive-upload`
9. **Google Drive dialog from the Sessions list states the wrong keep time.** `GameDriveDialog.jsx:32` reads `session.videos`, which list rows don't carry
10. **Back office: renaming yourself leaves the old name in the top bar; clearing Company link keeps the old slug; removing camera 1 while camera 2 is set gives a misleading message.** `requests/backoffice/admins.js:21-32`; `CompanyFormDrawer.jsx:154` vs `companies.controller.js:350`; `CameraSection.jsx:201-217` vs `cameraProblem`
11. **Logout gives no feedback while pending; a double click sends two requests.** `BasicLayout.jsx` — disable while `logout.isPending`

## Expected

Each item behaves as its fix line in [fix.md](fix.md) describes.

## Actual

As listed above.

## Resolution

All 11 items fixed (by a helper agent, reviewed). Notable: `SearchInput` takes `maxLength` (default 100) and Sessions / Venues / Companies keep their toolbar on an error; court and venue changes also refresh the Open Play, Tournaments and Clubs pickers; Open Play / Tournament refunds refresh Payments and the reverse; the move quote accepts up to 1440 minutes (test in `bookings.test.js`); a per-video Send to Drive is hidden — and refused by the API with 409 — when the court's Drive isn't connected (shared `courtDrive()` in `sessions.controller.js`; `drive-direct.test.js` updated); "from today" is the Bookings default, not a filter; Pair a device shows for Waiting games; the Company link help text says an empty link keeps the current one; camera 1 can't be removed while camera 2 is set; Logout is disabled while it runs.
