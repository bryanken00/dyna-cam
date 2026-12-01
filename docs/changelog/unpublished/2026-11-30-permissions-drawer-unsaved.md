---
type: fixed
impact: patch
audience: user
ref: BUG-025
---

After discarding changes in Users → Manage permissions, the next user's permissions open clean
instead of asking to discard changes that were never made.

## Dev notes

- front/: `UserPermissionsDrawer.jsx` resets its rows and the "unsaved" flag whenever it opens,
  switches user or gets fresh data.
