# BUG-047 · Admin pages go stale: day grid, booking stats, live tournament — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced steps 3, 4 and 5 in bug.md — confirmed from the code (no invalidation / no polling / state copied once); the fixed behaviour clicked through 2026-12-03 (below)
- [x] Root cause confirmed and written in bug.md

## Fix

- [x] `openPlay.js` `useOpenPlayMutation` and `tournaments.js` `useTournamentMutation` also invalidate `["bookings"]`
- [x] `sessions.js` `useCancelSession` / `useEndSession` (and any other session write that frees or takes court time) also invalidate `["bookings"]` — and Add time (`useExtendSession`)
- [x] Bookings: the list query gets the same 60 s `refetchInterval` as the day query while Day view is open (or the stats come back with the day data) — 60 s while Day view is open
- [x] `useGetTournament` polls (e.g. 15 s) while the tournament is `Live` — 15 s while `Live`
- [x] `MatchRow` re-seeds `a` / `b` / `when` when `m.scoreA` / `m.scoreB` / `m.scheduledAt` change and the field isn't being edited — a box with an unsaved change keeps it

## Check nothing else broke

- [x] Searched other mutations that write `court_closures` or games (closures, courts, venue hours) for the same missing `["bookings"]` invalidation — closures, booking settings and payments already refreshed `["bookings"]`; courts and venues refreshed only the pickers — now the day grid too
- [x] Typing a score isn't overwritten by a poll mid-edit — a box whose value differs from the last server value isn't replaced

## Wrap-up

- [x] `cd front && npm run lint && npm run build` passes — no new warnings (the 9 are older)
- [x] The steps in bug.md no longer reproduce — browser 2026-12-03, all three steps:
  - **Day grid:** an Open Play session added through the API showed as Closed within 57.8 s with no reload (the 60 s poll), and its cells don't open New booking. A change made in the same tab shows in 0.2 s.
  - **Stats:** "Booked today" 2 → 3 and "Waiting for payment" 0 → 1 in 55 s with no reload.
  - **Live tournament on two tabs:** tab B showed 11–7 in 13.9 s and the change to 11–9 in 14.8 s; Change score starts from the new numbers, and a half-typed score is kept.
  - **Still possible:** a change made in another tab or by another staff member still shows as free for up to 60 s.
- [x] Changelog entry added (`type: fixed`, `ref: BUG-047`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
