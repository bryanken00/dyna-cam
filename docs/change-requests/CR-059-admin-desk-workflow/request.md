# CR-059 · Admin desk workflow: remember where I was, find things faster, tablet-friendly

> **Status:** In progress · **Requested:** 2026-12-03 · **Requested by:** bryanken00, DGSI · **Size:** M
> **Checklist:** [checklist.md](checklist.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) · **Related:** PLAN-003 (bookings), PLAN-009 phases E–F (tournaments, clubs), [system review 2026-12-03](../../system-review-2026-12-03.md)

## Requested change

Make the Admin portal quicker for venue staff at the desk, often on a tablet:

- Bookings remembers the venue, date and view after a reload, Back, or opening a link.
- After signing in, staff land on the page they were trying to open.
- Payments can be searched by booking code or player. Clubs can be searched and filtered by
  venue, and are paged. Tournaments can be filtered by venue.
- Small action buttons are big enough to tap on a tablet.
- The venue form's address picker doesn't download a 5 MB file.
- Names show correctly without slowing down big tables.

## Today

- Bookings resets to the first venue, today and Day view on every reload, Back, or opened
  link. Staff at companies with several venues pick their venue again each time.
- Signing in (including after a session ends mid-task) always lands on the first sidebar page.
  Deep links, such as a booking link from Sessions, are lost.
- Payments filters by venue, status and date but can't search by code or player.
- Clubs loads every club with no paging, search or venue filter.
- Tournaments filters by status only.
- Small icon buttons (row actions, withdraw, cancel spot) are 32 px.
- Picking a city in the venue form downloads every barangay in the country (about 4.9 MB) and
  filters it in the browser.
- Text decoding runs inside table cells about 220 times per page render, each call building a
  hidden element.

## Why

Desk staff switch between bookings, payments and players all day. Losing their place, and
re-picking the venue, costs time on every action. Tablets are the main desk device.

## Scope

**In**

- Bookings venue, date and view in the page address.
- Return-to-page after sign-in (Admin pages only).
- Search and filters on Payments, Clubs (with paging) and Tournaments.
- 44 px small buttons on touch screens.
- Barangays loaded per province or city.
- Decoding text once when data arrives.

**Out**

- New reports or exports (a separate plan).
- Drag-to-move bookings on the day grid (a separate CR if wanted).

## Acceptance criteria

- Reloading Bookings, or pressing Back to it, keeps the venue, date and view. A copied
  Bookings link opens the same venue, date and view.
- Opening an Admin link while signed out, then signing in, lands on that page.
- Payments finds a payment by booking code or player name.
- Clubs can be searched and filtered by venue, and pages through a long list.
- Tournaments can be filtered by venue.
- Row actions and other small buttons are easy to tap on a tablet.
- Picking a city in the venue form no longer pauses to download a large file.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Admin: Bookings, Login, Payments, Clubs, Tournaments, Venue form; every table with row actions |
| Data | No migration. API: Payments list `search` (booking code / player name / email); Clubs list `page`, `pageSize`, `venueId`, `search`; Tournaments list `venueId`. All stay company-scoped. |
| Build / rollout | Barangay data split at build time into per-province files (or served by the API) |
| Permissions | None new |
| Existing users | Not breaking. Bookings links gain query parameters; old links still work. |
| Size | M: mostly frontend, with three small list-filter additions to the API and their tests |

## Open questions

- [x] Barangays? **Served from the API** (`GET /admin/address/barangays?city=`), so the 4.9 MB file never reaches the browser (default taken 2026-12-03).
- [x] 44 px targets? **Only on touch devices** (`@media (pointer: coarse)`), so desktop tables stay compact (default taken 2026-12-03).

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-03 | Approved with PLAN-011 |

## Revisions

- 2026-12-03 — created.
- 2026-12-03 — built on `cr/review-2026-12-03-admin`. Barangays: one **city** at a time
  (`GET /admin/address/barangays?city=`), the file moved to `back/server/data/address/`.
  Text decoding: `decodeHTML` now decodes **once**, so a literal `&amp;` stays as typed, and skips
  text with no `&` without touching the page. The ~220 per-cell calls stay where they are: with
  that skip they cost a string scan. Moving them into the queries would mean tracing every row
  into the drawers that decode it again, or names would be decoded twice. The same decoder fix
  went into `web-app/`. `chunkSizeWarningLimit` is 600, not removed: hls.js (~580 kB, loaded only
  with a video player) is the one chunk over Vite's 500 kB default.
