---
type: security
impact: major
audience: user
ref: CR-056
---

Sign-in is harder to attack. Wrong passwords now slow down further tries for a few seconds instead
of locking the account for 15 minutes, and every failed sign-in shows the same message. Super
admins sign in to the back office with a code from an authenticator app (set up on their next
sign-in, with 10 one-time recovery codes; another super admin can reset a lost one). Sessions are
kept where page scripts can't read them, so **everyone signs in once more** after this update.
Adding a staff user with an email used elsewhere no longer says where. When a company is
suspended, its recorder boxes finish the games already played and send their videos, then start
nothing new until the company is active again.

## Dev notes

- **Migration `061_account_security.sql`** (deploy with `--migrate`): `platform_admins.totpSecret`
  (encrypted with `DEVICE_SECRET_KEY`, rotated by `reencrypt.js`), `totpEnabledAt`, `totpLastStep`;
  table `platform_admin_recovery_codes` (SHA-256 hashes); `player_sign_in_codes.forApp`.
- **Env (`back/.env`)**: `LOGIN_FREE_ATTEMPTS` (3) and `LOGIN_MAX_DELAY_SECONDS` (30) replace
  `LOGIN_MAX_FAILED_ATTEMPTS` / `LOGIN_LOCK_MINUTES` (no longer read). New `COOKIE_SAME_SITE`
  (default `strict`) and `COOKIE_DOMAIN` (leave empty). `COOKIE_SECURE=true` in production as
  before.
- **nginx**: add the `Content-Security-Policy` from the runbook (§5) to both web apps. Their inline
  `index.html` scripts moved to `front/public/boot.js` and `web-app/public/theme.js`.
- **Deploy the API, `front/` and `web-app/` together**: refresh tokens moved from the reply body /
  `localStorage` into HttpOnly cookies — `dgs_staff_refresh` (path `/api/v1/admin/auth`),
  `dgs_backoffice_refresh` (`/api/v1/backoffice/auth`), `dgs_player_refresh`
  (`/api/v1/player/session`), `__Secure-` prefixed and `Secure` in production. `/refresh` and
  `/logout` read only the cookie (a body token is ignored); replies give only `refreshToken.expiresAt`.
  The mobile app's player session still sends its token in the body (sign-in codes made with
  `?app=1`; an `app` claim on the token). A player refresh by cookie also needs a trusted `Origin`.
- Sign-in: 429 `LOGIN_SLOW_DOWN` + `Retry-After` (never 423 `ACCOUNT_LOCKED`) for staff, back
  office and the password change; the count is per account, taken before the password check.
- Back office: `POST /backoffice/auth/login` → `{ totpRequired, setupRequired, challenge, setup? }`;
  `POST /auth/totp` (code or recovery code), `POST /auth/totp/setup` (→ `recoveryCodes`),
  `POST /auth/me/recovery-codes`, `POST /backoffice/admins/:id/reset-authenticator`; audit actions
  `TOTP_SETUP`, `TOTP_FAILED`, `RECOVERY_CODE_USED`, `RECOVERY_CODES_REGENERATE`,
  `ADMIN_TOTP_RESET`. A back-office token works only for an account with `totpEnabledAt`.
- Suspended company: device routes never 401 for it — `/device/jobs` hands out what's left of games
  already played, then 403 `COMPANY_SUSPENDED` + `Retry-After: 300`; `/device/config` adds
  `companySuspended`; no new game (`bookCourt` → booking check-in 403), no `/pair/app`, `/pair/enroll`
  → 403 (the box retries), a paired device whose game hasn't started → 403. Recorder box: a
  `COMPANY_SUSPENDED` answer is a pause (`ApiError.isSuspended`, polls every ≥ 5 min); older boxes
  just retry and never un-enrol.
- Admin → Users: an email used at another company → 409 "This email can't be used — ask the person
  for another."
- BUG-052: signing out (Admin, back office, player app) ends the local session only once the
  server has revoked it and cleared the cookie. If the call fails (offline, 5xx), the person stays
  signed in and sees "Couldn't sign out — check your connection and try again", because a
  page-only sign-out would leave the HttpOnly cookie's session alive. Logout still needs the CSRF
  token; a tab without one re-fetches it, which BUG-051 had made fail.
