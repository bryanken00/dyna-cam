---
type: security
impact: patch
audience: user
ref: BUG-012
---

Staff who manage users or roles can no longer change their own access, and can only give
others access up to the level they have themselves. The Owner can still change anyone's.

## Dev notes

- back/: new `utils/permissionGuard.js`, used by user permission overrides (single, bulk,
  remove), role permissions and user create / role change. Refusals are 403 ("You can't change
  your own access …" / "… above your own"); an unknown permission is 400. A permission the
  user or role already has, unchanged, can be re-saved.
- front/: Users → Manage permissions is hidden on your own row; levels above your own are
  disabled in the drawer.
- A manager who used to edit their own overrides will now be refused — they ask another admin
  or the Owner.
- Test: `back/tests/permission-self-grant.test.js`.
- BUG-012 (round 2): removing an override is checked too — it may not lift anyone above the remover; the Roles page and user Edit form stop you changing your own access.
