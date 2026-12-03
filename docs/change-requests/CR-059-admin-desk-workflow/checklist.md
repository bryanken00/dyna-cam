# CR-059 · Admin desk workflow: remember where I was, find things faster, tablet-friendly — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered

## Build

- [ ] API: Payments list accepts `search` (booking code, player name, email), company-scoped; test
- [ ] API: Clubs list accepts `page`, `pageSize`, `venueId`, `search` and returns `pagination`; test that another company's venue → empty / 404
- [ ] API: Tournaments list accepts `venueId`; test
- [ ] Bookings (`pages/Admin/DynaCam/Bookings/hooks.jsx:50-54`): `view`, `venueId`, `date` read from and written to search params (as `?booking` already is), `replace` on change
- [ ] Return-to-page: `Auth` (`routes/ValidateAuth.jsx:10-12`) passes `state={{ from: location }}`; after login (`UnAuth` / `pages/Admin/Login.jsx`) go to `from` when it starts with `/admin/` and isn't the login page, else `/admin/home`; same for the back office with `/backoffice/`
- [ ] Payments page: search box (debounced); Clubs page: search, venue filter, pagination; Tournaments page: venue filter
- [ ] `components/ui/button.jsx:30` `icon-sm`: 44 px hit area on touch (`pointer: coarse`) without changing the desktop look
- [ ] `utils/psgc.js:48`: load a city's barangays from a new API route `GET /admin/address/barangays?city=` (data moved server-side) instead of `refbrgy.json` (6.6 MB source, 4.9 MB chunk); drop `chunkSizeWarningLimit: 1000` in `vite.config.js:89` if nothing else needs it
- [ ] `decodeHTML`: decode text fields once in the requests layer (`select`) for list queries; remove per-cell calls; fix the decode loop so a literal `&amp;` typed by a user stays as typed

## Acceptance

- [ ] Bookings keeps venue, date and view across reload, Back and a copied link
- [ ] Sign-in returns to the Admin page you opened
- [ ] Payments search by code and by player
- [ ] Clubs search, venue filter and paging
- [ ] Tournaments venue filter
- [ ] Small buttons easy to tap on a tablet
- [ ] Venue form city pick without a big download

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] Changelog entry added (`ref: CR-059`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
