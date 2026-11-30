# BUG-016 · Save preview reloads every second and never plays — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Freeze the preview's length when Preview is tapped (pass the signed stretch's length, not the live one)
- [ ] Keep `lengthSeconds` out of the effect dependencies (read it from a ref for the stop-at-end check)
- [ ] Keep the `<video>` mounted in the error state (overlay the message) so Preview again works

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] Live view, Save and the camera switch on the same page

## Wrap-up

- [ ] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-016`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
