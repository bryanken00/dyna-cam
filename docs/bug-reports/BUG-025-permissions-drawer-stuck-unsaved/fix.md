# BUG-025 · Manage permissions stays "unsaved" after a discard — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Clear `hasChanges` when the drawer opens for a user (or in the `[data]` effect, and on Discard)

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] Saving and Reset still work

## Wrap-up

- [ ] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-025`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
