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

## Resolution

`GET /auth/me` returns phone, image, role and company; `PUT /auth/me` leaves absent fields unchanged; Account Settings loads the saved profile and merges replies into the stored user. Test: `back/tests/profile-keeps-phone.test.js`.
