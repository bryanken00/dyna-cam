# BUG-025 · Manage permissions stays "unsaved" after a discard — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] Clear `hasChanges` when the drawer opens for a user (or in the `[data]` effect, and on Discard)

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] Saving and Reset still work

## Wrap-up

- [x] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-025`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
