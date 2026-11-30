# BUG-029 · Preview, then Save, saves a different stretch than the one previewed — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] `onPreview`: pin the handles to the previewed stretch (`setPickedFrom(from); setPickedTo(to)`), so Save sends exactly what was watched; moving a handle closes the preview as today

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] Save without a preview still follows "now"

## Wrap-up

- [ ] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-029`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
