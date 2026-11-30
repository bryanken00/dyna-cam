---
type: security
impact: patch
audience: user
ref: BUG-011
---

Signing out of the Admin portal now ends the session on the server too, and a session's
long-lived renewal key can no longer be used to open Admin pages directly.

## Dev notes

- back/: the staff JWT strategy (`middlewares/passport.jwt.config.js`) refuses any token whose
  `type` isn't `access`. Existing access tokens keep working; nobody is signed out by the deploy.
- front/: Logout calls `POST /admin/auth/logout` (revokes the refresh token) before clearing the
  local session, and still signs out locally if that call fails.
- Test: `back/tests/staff-token-type.test.js`.
