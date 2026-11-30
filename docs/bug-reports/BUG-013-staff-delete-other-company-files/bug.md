# BUG-013 · Any staff account can delete another company's uploaded files

> **Status:** Fixed · **Severity:** Critical · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

`DELETE /api/v1/upload/file` needs only a staff sign-in: no permission and no company check, so any staff member of any company can delete another company's venue logos, snapshots and other shared uploads.

## Where

- **Page / screen / endpoint:** `DELETE /api/v1/upload/file` (also: saving a venue's logo path)
- **Account / role:** any signed-in staff account, even with no permissions
- **Environment:** all (code-level)

## Steps to reproduce

1. As company A, upload a venue logo.
2. Read its signed `logoUrl` from any public page (`/public/venues`, the TV board, Open Play).
3. Signed in as a zero-permission staff member of company B, `DELETE /api/v1/upload/file` with that path.

## Expected

404 — company B can't touch company A's files.

## Actual

The file is deleted; company A's logo is gone.

## Root cause

[upload.controller.js:89-110](../../../back/server/src/controllers/v1/upload/upload.controller.js#L89) checks only that the
path stays inside `public/uploads` and `canAccessUpload()`.
[uploads.js:38-48](../../../back/server/src/utils/file/uploads.js#L38) allows **any** file under
`public/uploads/admin/`; only the per-user folders (avatars, signatures) are tied to an owner, and
nothing records which company a file belongs to. The route has no `checkPermission`. The same gap
lets a company save another company's file as its own venue logo
([venues.controller.js:49](../../../back/server/src/controllers/v1/admin/venues.controller.js#L49)).

## Resolution

General uploads are stored per company (`uploads/admin/images/{companyId}/`); `canAccessUpload()` allows only your own avatar / signature and your company's images — never clips or snapshots; a venue may keep a pre-fix flat-folder logo only if it's already one of its company's logos. Tests in `back/tests/uploads.test.js`.
