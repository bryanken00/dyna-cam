# BUG-030 · A deleted court's own rate (or closure) stops Booking settings from saving — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Deleting a court also retires its own rates (and its future closures) in the same transaction
- [ ] Booking settings / closures lists skip a deleted court's rows (or show them as "court deleted — remove")
- [ ] Retire the rates and future closures of courts already deleted, with a new numbered data-only migration
- [ ] Tests: delete a court with a rate → settings save works; its rate is gone

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] Rates without a court (venue-wide) unchanged

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-030`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
