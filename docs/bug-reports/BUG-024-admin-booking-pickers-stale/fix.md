# BUG-024 · Admin booking pickers stay stale after court, venue and refund changes — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Courts / venues mutations: also invalidate `["bookings"]`, `["bookingSettings"]`, `["payments","options"]`
- [ ] Refund: invalidate `["bookings"]`; closures: invalidate `["payments"]`

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] Searched the other mutations for missing cross-module invalidation

## Wrap-up

- [ ] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-024`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
