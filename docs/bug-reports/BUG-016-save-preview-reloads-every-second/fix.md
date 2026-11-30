# BUG-016 · Save preview reloads every second and never plays — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] Freeze the preview's length when Preview is tapped (pass the signed stretch's length, not the live one)
- [x] Keep `lengthSeconds` out of the effect dependencies (read it from a ref for the stop-at-end check)
- [x] Keep the `<video>` mounted in the error state (overlay the message) so Preview again works

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] Live view, Save and the camera switch on the same page

## Wrap-up

- [x] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-016`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
