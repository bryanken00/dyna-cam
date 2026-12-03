# BUG-049 · Admin portal: minor issues found in the 2026-12-03 review

> **Status:** Open · **Severity:** Low · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI) — system review 2026-12-03
> **Fix checklist:** [fix.md](fix.md)

## Summary

Low-severity issues in the Admin portal (`front/`) from the
[system review 2026-12-03](../../system-review-2026-12-03.md), grouped so each can be ticked
off on its own. Plan: [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md).

## Where

- **Page / screen / endpoint:** `front/src/pages/Admin/**`, `front/src/components/**`, `front/src/routes/index.jsx`
- **Environment:** all

## Steps to reproduce / Root cause

Each item names what's wrong and the code behind it.

1. **Error panels show axios's own text.**
   - They render `error.message`, which axios always fills ("Request failed with status code
     500"). So the friendly fallback never shows, the API's message is ignored, and most have no
     Retry.
   - Pages:
     - [Users/index.jsx:94](../../../front/src/pages/Admin/UserManagement/Users/index.jsx#L94)
     - [Roles/index.jsx:62](../../../front/src/pages/Admin/UserManagement/Roles/index.jsx#L62)
     - [CourtSetup/index.jsx:87](../../../front/src/pages/Admin/Setup/CourtSetup/index.jsx#L87)
     - [Venues/index.jsx:172](../../../front/src/pages/Admin/Setup/Venues/index.jsx#L172)
     - [ClosuresSection.jsx:61](../../../front/src/pages/Admin/Setup/VenueDetail/components/ClosuresSection.jsx#L61)
     - [Dashboard/index.jsx:72, 207](../../../front/src/pages/Admin/Dashboard/index.jsx#L207)
     - [AuditTrail/index.jsx:93](../../../front/src/pages/Admin/AuditTrail/index.jsx#L93)
     - [Payments/index.jsx:74](../../../front/src/pages/Admin/DynaCam/Payments/index.jsx#L74)
     - [Clubs/index.jsx:23](../../../front/src/pages/Admin/DynaCam/Clubs/index.jsx#L23)
     - [Bookings/index.jsx:312](../../../front/src/pages/Admin/DynaCam/Bookings/index.jsx#L312)
     - [BookingDetailSheet.jsx:221](../../../front/src/pages/Admin/DynaCam/Bookings/components/BookingDetailSheet.jsx#L221)
     - [OpenPlay/index.jsx:69](../../../front/src/pages/Admin/DynaCam/OpenPlay/index.jsx#L69)
     - [Sessions/index.jsx:262](../../../front/src/pages/Admin/DynaCam/Sessions/index.jsx#L262)
     - [Tournaments/index.jsx:53](../../../front/src/pages/Admin/DynaCam/Tournaments/index.jsx#L53)
   - [Bookings/index.jsx:131](../../../front/src/pages/Admin/DynaCam/Bookings/index.jsx#L131)
     already does it right (`response?.data?.message` first, then Try again).
2. **The sidebar breaks at exactly 992 px.**
   - [BasicLayout.jsx:58](../../../front/src/components/layout/BasicLayout.jsx#L58) uses
     `width < 992`, but [Sidebar.jsx:767](../../../front/src/components/layout/Sidebar.jsx#L767)
     uses `width <= 992`. At 992 px the content keeps its 260 px margin while the sidebar is a
     closed drawer.
   - [useWindowSize.js](../../../front/src/hooks/useWindowSize.js) isn't throttled, so the
     layout re-renders on every resize event.
3. **Account Settings has notification toggles that do nothing.**
   [NotificationSection.jsx:4-13](../../../front/src/pages/Admin/AccountSettings/components/NotificationSection.jsx#L4-L13)
   saves the toggles to localStorage only, and nothing reads them, so staff think they've opted in
   or out.
4. **The `/components` developer gallery is public in production.**
   [routes/index.jsx:45-52](../../../front/src/routes/index.jsx#L45-L52) has no DEV guard.
5. **The "⋮" row-actions button has no name.**
   [RowActions.jsx:21-27](../../../front/src/components/RowActions.jsx#L21-L27) is an icon-only
   trigger with no `aria-label`, used on every table row. Screen readers say only "button".
6. **"Start the tournament" and "Finish" change state in one click.**
   `handleStatus` mutates with no confirm
   ([TournamentDetail/hooks.jsx:57-60](../../../front/src/pages/Admin/DynaCam/TournamentDetail/hooks.jsx#L57-L60)),
   while Cancel does ask (`:62-71`).

## Expected

Each item behaves as its fix line in [fix.md](fix.md) describes.

## Actual

As listed above.

## Resolution

—
