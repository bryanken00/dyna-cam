# BUG-014 · Saving Account Settings deletes your phone number

> **Status:** Fixed · **Severity:** High · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

The Account Settings profile form always opens with an empty phone, so any profile save (say, fixing a first name) writes `phone = NULL` and silently deletes the number staff set for that account.

## Where

- **Page / screen / endpoint:** Admin → Account Settings → Profile · `PUT /api/v1/admin/auth/me`
- **Account / role:** any staff account with a phone on file
- **Environment:** all

## Steps to reproduce

1. As an admin, set a staff member's phone in Users → Edit.
2. Sign in as that staff member → Account Settings → Profile (the phone field is empty).
3. Change the first name → Save. Check the user in Users.

## Expected

The form shows the saved phone; saving the name keeps it.

## Actual

The phone is cleared. (The same PUT also sets `imageUrl = NULL`.)

## Root cause

[ProfileSection.jsx:52-66](../../../front/src/pages/Admin/AccountSettings/components/ProfileSection.jsx#L52) fills the
form from `useAdminAuthStore.userData`, which comes only from the login response. The login query
([auth.controller.js:224-225](../../../back/server/src/controllers/v1/auth/auth.controller.js#L224)) doesn't select
`u.phone` and `getMeApi` is never called, so `phone` is always empty. `PUT /auth/me`
([auth.controller.js:656-669](../../../back/server/src/controllers/v1/auth/auth.controller.js#L656)) writes
`phone || null` and `imageUrl || null` unconditionally.

Related: after the save the store gets `response.data.user` (`{...req.user}`), which has no
`roleName` / `companyName`, so the account menu loses the role and company until the next login
(`ProfileSection.jsx:63`).

## Reopened 2026-11-30 (QA round 2)

**Regression from the fix.** `GET /auth/me` returns `...req.user`, which includes
`mustChangePassword`, and Account Settings merges the whole reply into the stored user
([ProfileSection.jsx:50-58](../../../front/src/pages/Admin/AccountSettings/components/ProfileSection.jsx#L50)). The reply is
cached 60 s and the password section never refreshes it, so a staff member who just changed a
temporary password and comes back to Account Settings within a minute gets
`mustChangePassword: true` merged back — the "Change your password to continue" lock returns on
every page until a reload. (Round-2 Admin QA R1; confirmed in code.) Also: Account Settings' name
fields lack the API's 50-character limit.

## Resolution

Round 2: Account Settings merges only profile fields (name, phone, role, company) from `/auth/me` and save replies — never `mustChangePassword` — and the password change refreshes `["account","me"]`; first / last name max 50.

`GET /auth/me` returns phone, image, role and company; `PUT /auth/me` leaves absent fields unchanged; Account Settings loads the saved profile and merges replies into the stored user. Test: `back/tests/profile-keeps-phone.test.js`.
