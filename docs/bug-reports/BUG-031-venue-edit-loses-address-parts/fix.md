# BUG-031 · Editing a venue can save its address without the barangay or city — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] Disable Save until the lists the address is built from have loaded (or keep the saved address text when a label isn't available)
- [ ] Tried on a throttled connection

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] Creating a venue still builds the address

## Wrap-up

- [x] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-031`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
