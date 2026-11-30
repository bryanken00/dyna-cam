# BUG-034 · A club member removed by staff can rejoin straight away — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Decide: should a removed player be able to ask again (Approval) / rejoin (Open)?
- [ ] If not: tell "left" from "removed" (a new status value via a new migration, or a `removedBy`), and refuse a removed player's join with a clear message

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] Leaving and rejoining on your own still works

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-034`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
