# BUG-025 · Manage permissions stays "unsaved" after a discard

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

After discarding changes in Manage permissions, every user's permissions drawer opens with Save and Reset enabled and asks "Discard changes?" on close, though nothing was edited.

## Where

- **Page / screen / endpoint:** Admin → User Management → Users → Manage permissions
- **Account / role:** staff with Users write
- **Environment:** all

## Steps to reproduce

1. Open a user's Manage permissions, change a level, close, confirm Discard.
2. Open any user's Manage permissions.

## Expected

A clean drawer (Save disabled, no discard prompt).

## Actual

Save and Reset are enabled and closing asks to discard again.

## Root cause

[UserPermissionsDrawer.jsx:80](../../../front/src/pages/Admin/UserManagement/Users/components/UserPermissionsDrawer.jsx#L80) resets
`hasChanges` only on a successful save or Reset (`:106-108`). The drawer stays mounted
(`Users/index.jsx:274`) and the `[data]` effect reloads the rows without clearing `hasChanges`.

## Resolution

The permissions drawer resets its rows and `hasChanges` whenever it opens, switches user or gets fresh data.
