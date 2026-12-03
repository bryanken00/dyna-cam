# BUG-047 · Admin pages go stale: day grid, booking stats, live tournament

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI) — system review 2026-12-03
> **Fix checklist:** [fix.md](fix.md)

## Summary

Three Admin pages keep showing old data after something changes. The Bookings day grid doesn't
refresh after Open Play, tournament or game changes, so staff pick an hour that looks free and get
a conflict. The Bookings stat cards never refresh while the Day view is open. On a live
tournament day, the tournament page shows old scores and times on other tablets.

Source: [system review 2026-12-03](../../system-review-2026-12-03.md) ·
plan [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md).

## Where

- **Page / screen / endpoint:** Admin → Bookings (Day view) · Admin → Tournaments → a tournament
- **Account / role:** any staff with `bookings` / `tournaments` read
- **Environment:** all

## Steps to reproduce

1. Open Bookings → Day view for a venue and date.
2. In another tab (or the same one), add an Open Play session or a tournament day on that venue's
   courts, or end or cancel a game from Sessions.
3. Back in Bookings, the grid still shows that time as free for up to 60 s. Click it → New
   booking → save → 409.
4. With Day view open, let a player book online: the grid shows it within 60 s, but "Booked
   today" and "Booking payments today" don't change until reload.
5. Open a Live tournament on two tablets. Score a match on tablet A. Tablet B still shows the
   old score. "Change score" there starts from the old numbers.

## Expected

The grid and stats match the server after any change that takes court time, and a live
tournament page shows other tablets' scores.

## Actual

As above.

## Root cause

1. **Day grid not invalidated.** It is keyed `["bookings","day",venueId,date]`
   ([bookings.js:59-64](../../../front/src/services/requests/admin/bookings.js#L59-L64)).
   - Open Play writes refresh only `["openPlay"]` and `["payments"]`
     ([openPlay.js:30-41](../../../front/src/services/requests/admin/openPlay.js#L30-L41)).
   - Tournament writes refresh only `["tournaments"]` and `["payments"]`
     ([tournaments.js:10-21](../../../front/src/services/requests/admin/tournaments.js#L10-L21)).
   - `useCancelSession` and `useEndSession` refresh `["sessions"]` (and `["clips"]`) only
     ([sessions.js:133-170](../../../front/src/services/requests/admin/sessions.js#L133-L170)).
   - All of them change `court_closures` or games, which the day grid shows.
2. **Stats never re-poll.** The stats come from the list query
   ([Bookings/hooks.jsx:102-117](../../../front/src/pages/Admin/DynaCam/Bookings/hooks.jsx#L102-L117),
   read at `:399`), which has no `refetchInterval`. Only the day query polls (`:92`), and
   `refetchOnWindowFocus` is off app-wide
   ([queryClient.js:9](../../../front/src/config/queryClient.js#L9)).
3. **Tournament page.**
   - `useGetTournament` has no `refetchInterval`
     ([tournaments.js:35-41](../../../front/src/services/requests/admin/tournaments.js#L35-L41)).
   - `MatchRow` copies `scoreA`, `scoreB` and `scheduledAt` into local state once
     ([DivisionCard.jsx:49-51](../../../front/src/pages/Admin/DynaCam/TournamentDetail/components/DivisionCard.jsx#L49-L51)),
     so even a refetch doesn't update the inputs.

## Resolution

Fixed 2026-12-03 on `fix/review-2026-12-03-flows`:

1. Day grid: every write that takes or frees court time refreshes `["bookings"]` — Open Play
   (`useOpenPlayMutation`), tournaments (`useTournamentMutation`), and a game's cancel, end and
   Add time (`sessions.js`). Courts and venues (`invalidatePickers`) now refresh
   `["bookings","day"]` as well as the pickers, so a court added, stopped or removed changes the
   grid's columns.
2. Stat cards: the list query (which brings `stats`) polls every 60 s while Day view is open,
   like the day query.
3. Tournament: `useGetTournament` polls every 15 s while the tournament is `Live`. `MatchRow`
   re-seeds its score and time boxes when the server's values change (during render, not an
   effect) — except a box this tablet has changed and not saved, which keeps the typed value.

Checked by reading the code and with `npm run lint && npm run build`; not clicked through in a
browser.
