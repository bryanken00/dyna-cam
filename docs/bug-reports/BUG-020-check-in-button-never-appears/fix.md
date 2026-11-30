# BUG-020 · Check-in button never appears on a booking or session page left open — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Booking hooks: also refetch a Confirmed booking around `checkInFrom` / the end / the cut-off (schedule a refetch at the next boundary)
- [ ] Open Play session: refetch at the session's start and while Live
- [ ] Turn `refetchOnWindowFocus` back on for these queries (phones returning to the tab)

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] Pending bookings still poll every 5 s / 30 s

## Wrap-up

- [ ] `cd front && npm run lint && npm run build` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-020`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
