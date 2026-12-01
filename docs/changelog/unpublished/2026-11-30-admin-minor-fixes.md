---
type: fixed
impact: patch
audience: user
ref: BUG-026
---

Smaller fixes across the Admin portal: the Users and Roles cards count everyone, not just the
page shown; Payments names Open Play and tournament payments correctly; the activity log can be
filtered by every module; staff without the Dashboard start on a page they can open; booking
search finds a phone number typed without spaces; error messages say when something failed to
load; and forms warn about limits before saving.

## Dev notes

- back/: `GET /admin/users` and `GET /admin/roles` also return `stats` (company-wide, Owner
  excluded); bookings search also matches the phone's digits. Tests: `owner-protection.test.js`,
  `bookings.test.js`.
- front/: new `routes/AdminHome.jsx` at `/admin/home` (login, Access Denied and 404 land there).
