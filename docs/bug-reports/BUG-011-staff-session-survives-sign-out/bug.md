# BUG-011 · A staff session keeps working after sign-out

> **Status:** Fixed · **Severity:** Critical · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

A staff member's refresh token is accepted as an access token on every Admin route for 7 days, and signing out of the Admin portal never tells the server — so a copied or stolen token keeps working after sign-out, a password change or a reset.

## Where

- **Page / screen / endpoint:** every `/api/v1/admin/*` and `/api/v1/upload/*` route · Admin portal → account menu → Logout
- **Account / role:** any staff account
- **Environment:** all (code-level)

## Steps to reproduce

1. Sign in to the Admin portal and copy `refreshToken` from localStorage (`<VITE_STORE_KEY>-admin-auth`).
2. Sign out (account menu → Logout).
3. `curl -H "Authorization: Bearer <refreshToken>" http://localhost:4021/api/v1/admin/users`

## Expected

401 — a refresh token is only for `/auth/refresh`, and sign-out ends the session on the server.

## Actual

200 with the users list, for up to 7 days (`JWT_REFRESH_EXPIRES_IN`), whatever the user does.

## Root cause

Two faults together:

1. [passport.jwt.config.js:14-27](../../../back/server/src/middlewares/passport.jwt.config.js#L14) verifies signature, issuer and
   audience but never the token's `type`. Refresh tokens ([jwt.js:128-145](../../../back/server/src/utils/jwt.js#L128))
   are signed with the same key, issuer and audience and carry `userId`, so the strategy accepts
   them. `verifyAccessToken()` ([jwt.js:191](../../../back/server/src/utils/jwt.js#L191)), which does check
   `type === "access"`, isn't used by passport. Logout, password change, reset and refresh-reuse
   detection only touch `refresh_tokens`, which the Bearer check never reads.
2. The portal's Logout ([BasicLayout.jsx:238](../../../front/src/components/layout/BasicLayout.jsx#L238) `onLogout={reset}`)
   only clears local state; `useLogoutAdmin` / `logoutAdminApi`
   ([auth.js:44](../../../front/src/services/requests/admin/auth.js#L44)) is never called, so the refresh token
   isn't revoked server-side either.

Tokens sit in localStorage on the same origin as the public no-login pages, so one XSS anywhere in
`front/` would hand an attacker a 7-day, sign-out-proof Admin session. Back-office and player
tokens check `type` and are not affected.

## Resolution

The staff JWT strategy refuses any token whose `type` isn't `access` (`back/server/src/middlewares/passport.jwt.config.js`), and the Admin portal's Logout calls the server logout (revoking the refresh token) before clearing the local session (`front/src/components/layout/BasicLayout.jsx`, `services/requests/admin/auth.js`). Test: `back/tests/staff-token-type.test.js`.
