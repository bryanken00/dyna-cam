# CR-059 · Admin desk workflow: remember where I was, find things faster, tablet-friendly — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered

## Build

- [x] API: Payments list accepts `search` (booking code, player name, email), company-scoped; test — any payment's code, player / team name, email; `tests/admin-desk-lists.test.js`
- [x] API: Clubs list accepts `page`, `pageSize`, `venueId`, `search` and returns `pagination`; test that another company's venue → empty / 404 — test: another company gets an empty list
- [x] API: Tournaments list accepts `venueId`; test
- [x] Bookings (`pages/Admin/DynaCam/Bookings/hooks.jsx:50-54`): `view`, `venueId`, `date` read from and written to search params (as `?booking` already is), `replace` on change — `view`, `venue`, `date`; last venue also remembered
- [x] Return-to-page: `Auth` (`routes/ValidateAuth.jsx:10-12`) passes `state={{ from: location }}`; after login (`UnAuth` / `pages/Admin/Login.jsx`) go to `from` when it starts with `/admin/` and isn't the login page, else `/admin/home`; same for the back office with `/backoffice/` — `returnPath()` in `ValidateAuth.jsx`, same area only
- [x] Payments page: search box (debounced); Clubs page: search, venue filter, pagination; Tournaments page: venue filter
- [x] `components/ui/button.jsx:30` `icon-sm`: 44 px hit area on touch (`pointer: coarse`) without changing the desktop look — every icon size; `::after` hit area on `pointer: coarse`
- [x] `utils/psgc.js:48`: load a city's barangays from a new API route `GET /admin/address/barangays?city=` (data moved server-side) instead of `refbrgy.json` (6.6 MB source, 4.9 MB chunk); drop `chunkSizeWarningLimit: 1000` in `vite.config.js:89` if nothing else needs it — one city at a time; `chunkSizeWarningLimit` 600 (hls.js ~580 kB still needs it)
- [x] `decodeHTML`: decode text fields once in the requests layer (`select`) for list queries; remove per-cell calls; fix the decode loop so a literal `&amp;` typed by a user stays as typed — decodes once and skips text with no `&` (front and web-app); per-cell calls kept — see request.md Revisions

## Acceptance

- [x] Bookings keeps venue, date and view across reload, Back and a copied link — browser 2026-12-03: `?view=List`, `?date=2026-12-05` kept across reload and opened in a new tab (venue shows in the address only with 2+ venues)
- [x] Sign-in returns to the Admin page you opened — signed out at `/admin/dyna-cam/payments?x=1#h` → back there after sign-in
- [x] Payments search by code and by player — `t6w kpd` and `T6WKPD` both find T6W KPD; no match → "No payments match your search" (fixed 2026-12-03, it said "No payments yet")
- [x] Clubs search, venue filter and paging — search and "No clubs match" tried; the venue filter shows with 2+ venues and paging with rows — API-tested
- [x] Tournaments venue filter — shows with 2+ venues (the dev company has one); API-tested
- [x] Small buttons easy to tap on a tablet — touch emulation: the 32 px ⋮ and 36 px Next day answer 21 px from the centre; desktop unchanged
- [x] Venue form city pick without a big download — Laoag → one `GET /admin/address/barangays?city=012812`, 80 barangays; no refbrgy download

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes — 723 tests
- [x] `cd front && npm run lint && npm run build` passes — 9 older lint warnings
- [x] Changelog entry added (`ref: CR-059`) — `2026-12-03-admin-desk-workflow.md`
- [x] Requester shown the result and signed off — bryanken00, 2026-12-14
- [x] `request.md` status set to `Done`
