---
type: fixed
impact: patch
audience: user
ref: BUG-014
---

Saving your profile in Account Settings no longer deletes your phone number. The form now opens
with the phone that's saved, and your role and company stay in the account menu after saving.

## Dev notes

- back/: `GET /admin/auth/me` also returns `phone`, `imageUrl` (signed), `roleName`,
  `companyName`; `PUT /admin/auth/me` leaves `phone` / `imageUrl` unchanged when they aren't
  sent (sent empty still clears).
- front/: Account Settings loads `GET /auth/me` (`useGetMe`) and merges replies into the stored
  user (signed image links are never stored).
- Test: `back/tests/profile-keeps-phone.test.js`.
- BUG-014 (round 2): Account Settings never merges `mustChangePassword` from a cached profile (it brought the password lock back); names max 50.
