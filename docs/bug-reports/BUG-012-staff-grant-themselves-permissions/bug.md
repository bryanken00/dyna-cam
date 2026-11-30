# BUG-012 · Staff with Users or Roles write can give themselves every permission

> **Status:** Fixed · **Severity:** Critical · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

A staff member who may edit users (or roles) can grant their own account — or their own role — any module at any level, including payments, the company's Xendit keys, settings and the audit trail.

## Where

- **Page / screen / endpoint:** Admin → User Management → Users → Manage permissions · `POST /api/v1/admin/user-permissions/:accountId` and `/:accountId/bulk` · `PUT /api/v1/admin/roles/:roleId`
- **Account / role:** a staff role with `users` write (or `roles` write) but not `payments` / `company-payments`
- **Environment:** all (code-level)

## Steps to reproduce

1. Sign in as a staff member whose role has Users → write and nothing else.
2. Users → your own row → Manage permissions → set Payments and Company payments to Write → Save (or POST the bulk endpoint with your own `accountId`).
3. Open Payments.

## Expected

Refused — nobody can raise their own access, or grant a level they don't hold.

## Actual

Saved; the staff member now has full payment access.

## Root cause

[user-permissions.controller.js:85-143](../../../back/server/src/controllers/v1/admin/user-permissions.controller.js#L85) (single) and
`:181-230` (bulk) look the account up with `MANAGEABLE_USER_SQL` (same company, not Deleted, not
Owner) but never exclude the caller's own `accountId`, never cap the granted level at the
caller's own, and don't check that `permissionId` exists.
[roles.controller.js:276-330](../../../back/server/src/controllers/v1/admin/roles.controller.js#L276) lets the caller rewrite
the permissions of the role they themselves hold, and
[users.controller.js:157-229](../../../back/server/src/controllers/v1/admin/users.controller.js#L157) can move a user into any
non-Owner role. All stay inside the caller's company.

## Reopened 2026-11-30 (QA round 2)

The fix guards grants but not **removals**. Removing a colleague's override drops them back
to their role's level, which can be above the remover's own:
`DELETE /admin/user-permissions/:accountId/:permissionId`
([user-permissions.controller.js:166-193](../../../back/server/src/controllers/v1/admin/user-permissions.controller.js#L166)) only refuses
your own account, and `POST /:accountId/bulk` deletes every override not in the new list without
checking the level that leaves. So a Users-write holder whose own access was cut by an override can
have a second account they control lift it, and anyone can lift a colleague's restriction above
their own level. (Found by the round-2 security review; confirmed in code.)

## Resolution

Round 2: removing an override counts as granting the role's level for it — the single remove and every override a bulk save drops are checked with `grantProblem` against `roleGrants(target.roleId)` (`user-permissions.controller.js`). The Roles page hides Manage permissions on the role you hold and disables levels above your own; the user Edit form doesn't let you change your own role. Test added to `back/tests/permission-self-grant.test.js`.

New `back/server/src/utils/permissionGuard.js`: nobody edits their own overrides or the role they hold, and nobody grants a level above their own (Owner exempt; unchanged existing grants may be re-saved; unknown permission → 400). Used by user permissions (single, bulk, remove), role permissions and user create / role change. The Users page hides Manage permissions on your own row and disables levels above your own. Test: `back/tests/permission-self-grant.test.js`.
