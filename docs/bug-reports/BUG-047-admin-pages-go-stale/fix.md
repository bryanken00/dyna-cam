# BUG-047 · Admin pages go stale: day grid, booking stats, live tournament — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced steps 3, 4 and 5 in bug.md
- [ ] Root cause confirmed and written in bug.md

## Fix

- [ ] `openPlay.js` `useOpenPlayMutation` and `tournaments.js` `useTournamentMutation` also invalidate `["bookings"]`
- [ ] `sessions.js` `useCancelSession` / `useEndSession` (and any other session write that frees or takes court time) also invalidate `["bookings"]`
- [ ] Bookings: the list query gets the same 60 s `refetchInterval` as the day query while Day view is open (or the stats come back with the day data)
- [ ] `useGetTournament` polls (e.g. 15 s) while the tournament is `Live`
- [ ] `MatchRow` re-seeds `a` / `b` / `when` when `m.scoreA` / `m.scoreB` / `m.scheduledAt` change and the field isn't being edited

## Check nothing else broke

- [ ] Searched other mutations that write `court_closures` or games (closures, courts, venue hours) for the same missing `["bookings"]` invalidation
- [ ] Typing a score isn't overwritten by a poll mid-edit

## Wrap-up

- [ ] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-047`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
