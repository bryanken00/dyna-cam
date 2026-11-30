# BUG-026 · Admin portal: minor issues found in QA

> **Status:** Fixed · **Severity:** Low · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

Low-severity Admin and back-office issues from the 2026-11-30 QA, grouped so each can be ticked off on its own. Each was traced in code; none loses data.

## Where

- **Page / screen / endpoint:** Admin portal (`front/src/pages/Admin/**`), back office
- **Environment:** all

## Steps to reproduce / Root cause

Each item names the page, what's wrong, and the code behind it.

1. **Payments shows Open Play and Tournament payments as "Replay".** `front/src/pages/Admin/Payments/hooks.jsx:31,208` — `KIND_LABEL` lacks `Open Play` / `Tournament` (the API returns them, `payments.controller.js:68-69`)
2. **Users / Roles stat cards count only the current page.** `Users/index.jsx:67-69` (Active / Inactive from the 10 rows shown, Total from the server); `Roles/index.jsx:47-49`
3. **Audit Trail module filter misses most modules.** `AuditTrail/hooks.jsx:30-37` offers 6; the API logs venues, courts, sessions, clips, payments, bookings, booking_settings, closures, open_play, tournaments, clubs, company-payments too. A failed export always shows the generic toast (Blob error body, `:109`)
4. **Staff without Dashboard land on Access Denied after login.** `AdminRoute.jsx:298` `UnAuth redirect="/admin/dashboard"`, `ProtectedRoute` fallback `/admin/dashboard`; "Go to Dashboard" reloads the denied page
5. **Account menu loses role and company after a profile save.** `ProfileSection.jsx:63` stores `{...req.user}` without `roleName`/`companyName` (fixed together with BUG-014)
6. **Waiting games stop the Sessions list auto-refresh.** `requests/admin/sessions.js:25` — `SESSION_LIVE_STATUSES` lacks `Waiting`
7. **Open Play queue End game with one score saves no score, silently.** `OpenPlayQueue/hooks.jsx:53` sends `{}`; warn or require both scores
8. **Booking search by phone needs the spaces.** `bookings.controller.js:184` `LIKE` on `0912 3456 789`; normalise digits like the booking code
9. **Times use the browser's time zone.** Sessions "ending soon" (`Sessions/index.jsx:92`), Dashboard alert "first seen … ago" (`Dashboard/index.jsx:49,105`) — use `manilaNow()` (`utils/dynaCam.js:163`)
10. **Error states show the wrong message.** `BookingSign/index.jsx:33` "Venue not found" for any error; `Bookings/index.jsx:130` "No venues yet" on a failed load; `ClubMembersSheet.jsx:182` "No members yet" on a failed load
11. **Deleting the last row on the last page leaves an empty page.** Users, Roles, Companies don't step back a page ("Showing 21 of 20")
12. **Forms miss backend limits / show buttons the API refuses.** Tournament 14-day limit (`TournamentFormDrawer.jsx:44-65`); division fee max 100000 (`DivisionFormDrawer.jsx:50`); user name 50 / email 100; "Generate draw" on Draft/Finished (`DivisionCard.jsx:211`, 409); Open Play edit `form.reset` on refetch may wipe edits (`PlaySessionFormDrawer.jsx:193-200`, likely)

## Expected

Each item behaves as described in its fix line in [fix.md](fix.md).

## Actual

As listed above.

## Resolution

All 12 items fixed (item 5 with BUG-014). Notable: the Users and Roles lists return company-wide `stats` (Owner excluded) for their cards; a new `/admin/home` sends staff to the first page they may open (login, Access Denied and 404 go there); booking search matches a phone typed without spaces; Sessions and Dashboard times use Manila time; error states say the load failed; list pages step back after deleting the last row; Admin forms carry the backend's limits and "Generate draw" shows only when the API allows it. Tests: `back/tests/owner-protection.test.js` (list stats), `back/tests/bookings.test.js` (phone search).
