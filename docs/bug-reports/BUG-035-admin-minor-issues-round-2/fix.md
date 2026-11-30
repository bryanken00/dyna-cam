# BUG-035 · Admin portal: minor issues found in QA round 2 — Fix checklist

> Bug: [bug.md](bug.md)

## Fix (one line per item in bug.md)

- [x] Search longer than 100 characters replaces the page with an error
- [x] Open Play / Tournaments / Clubs pickers stale after court or venue changes
- [x] Refunds from Open Play / Tournaments don't refresh Payments (and the reverse)
- [x] Move booking loses its quote for bookings longer than 6 hours
- [x] Deleting a closure / saving booking settings doesn't refresh the day grid
- [x] Bookings counts its default "from today" as an active filter
- [x] "Pair a device" hidden for a Waiting game in the session detail
- [x] "Send to Drive" on one video offered when the court's Drive isn't connected
- [x] Google Drive dialog from the Sessions list states the wrong keep time
- [x] Back office: renaming yourself leaves the old name in the top bar; clearing Company link keeps the old slug; removing camera 1 while camera 2 is set gives a misleading message
- [x] Logout gives no feedback while pending; a double click sends two requests

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] Changelog entry added (`type: fixed`, `ref: BUG-035`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
