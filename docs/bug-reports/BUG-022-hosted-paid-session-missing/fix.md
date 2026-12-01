# BUG-022 · A player-hosted Open Play with a fee is missing from the Open Play list — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] `payable()`: keep rows whose session is player-hosted (fee paid to the host)
- [x] API test: a hosted paid session at a no-Xendit venue is listed

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] A venue's own paid session at a no-Xendit venue is still hidden

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-022`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
