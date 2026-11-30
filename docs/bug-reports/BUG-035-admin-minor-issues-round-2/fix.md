# BUG-035 · Admin portal: minor issues found in QA round 2 — Fix checklist

> Bug: [bug.md](bug.md)

## Fix (one line per item in bug.md)

- [ ] Search longer than 100 characters replaces the page with an error
- [ ] Open Play / Tournaments / Clubs pickers stale after court or venue changes
- [ ] Refunds from Open Play / Tournaments don't refresh Payments (and the reverse)
- [ ] Move booking loses its quote for bookings longer than 6 hours
- [ ] Deleting a closure / saving booking settings doesn't refresh the day grid
- [ ] Bookings counts its default "from today" as an active filter
- [ ] "Pair a device" hidden for a Waiting game in the session detail
- [ ] "Send to Drive" on one video offered when the court's Drive isn't connected
- [ ] Google Drive dialog from the Sessions list states the wrong keep time
- [ ] Back office: renaming yourself leaves the old name in the top bar; clearing Company link keeps the old slug; removing camera 1 while camera 2 is set gives a misleading message
- [ ] Logout gives no feedback while pending; a double click sends two requests

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-035`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
