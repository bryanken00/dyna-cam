# BUG-019 · A multi-court booking's page shows one court's price but checkout charges the whole order — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Booking page API: return the order's code, total and its other bookings when `orderId` is set
- [ ] Player app (and front's Booking page): show the order total on Pay / Pay again and list the order's courts
- [ ] API test: the booking reply carries the order total

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] A single-court booking still shows its own price

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-019`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
