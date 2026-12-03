# CR-056 · Account security hardening — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered (suspended company's boxes; domains for cookies)

## Build

### 1 · Sign-in lockout and messages
- [x] `back/server/src/utils/loginLockout.js`: replace the hard lock with a progressive delay per account (e.g. 0, 1, 2, 4 … s, capped) plus the per-IP limiter; no 423 — `takeSignInTry` counts each try before the password check in one atomic UPDATE (`lockedUntil` = when the next may come); 3 free, then 1, 2, 4 … s capped at 30 (`LOGIN_FREE_ATTEMPTS`, `LOGIN_MAX_DELAY_SECONDS`); too early → 429 `LOGIN_SLOW_DOWN` + `Retry-After`; unknown emails on the same schedule in memory (`takeUnknownTry`). The password change uses it too
- [x] `auth.controller.js` login (`:176-219`): the same 401 "Invalid email or password" for unknown, deactivated (`:186-191`) and wrong-password cases; dummy hash on every failure path — a deactivated credential or user row checks the real hash, an unknown email the dummy one; a suspended company is still told so, but only after the right password
- [x] Back-office login: the same treatment
- [x] Tests: deactivated and unknown accounts get identical replies; the right password works after many wrong ones — `login-security.test.js`, `backoffice.test.js`, `client-ip.test.js`

### 2 · Users: taken email
- [x] `admin/users.controller.js:196`: if the email belongs to this company, keep today's message; otherwise a neutral one that doesn't confirm another company — "This email can't be used — ask the person for another." (409)
- [x] Test: another company's email → neutral message, nothing created — `account-security.test.js`

### 3 · Super admin two-step sign-in
- [x] Migration: `platform_admins.totpSecret` (encrypted with `secretBox`), `totpEnabledAt`, recovery code hashes — `061_account_security.sql`: also `totpLastStep` (a code is taken once), table `platform_admin_recovery_codes` (SHA-256), and `player_sign_in_codes.forApp`; `totpSecret` is in `reencrypt.js` for key rotation
- [x] Back-office login returns `TOTP_REQUIRED` with a short-lived challenge; `POST /backoffice/auth/totp` verifies the 6-digit code (±1 step, rate-limited) — 200 `{ totpRequired: true, setupRequired, challenge }` (a 5-minute platform token of its own type, never a session); RFC 6238 on `node:crypto` (`utils/totp.js`); the code step shares the password's slow-down, which isn't cleared until the code is right; `requirePlatformAdmin` also needs `totpEnabledAt`
- [x] First sign-in after rollout forces set-up (QR + confirm code) and shows 10 one-time recovery codes once (stored hashed); a recovery code signs in once instead of the 6-digit code; another super admin can reset it (audited in `platform_audit_trail`) — `POST /totp/setup`, `POST /me/recovery-codes` (new codes, needs a code), `POST /backoffice/admins/:id/reset-authenticator` (not yourself: 409; signs them out). Audit actions `TOTP_SETUP`, `TOTP_FAILED`, `RECOVERY_CODE_USED`, `RECOVERY_CODES_REGENERATE`, `ADMIN_TOTP_RESET`
- [x] `front/` back-office login and profile screens — Login: password → code (or set-up with a `qrcode.react` QR + the key as text) → recovery codes shown once (`components/RecoveryCodes.jsx`, copy / download); Your account: authenticator status + new recovery codes; Super admins: a Two-step column and Reset authenticator
- [x] Tests: no code → refused; wrong code → refused and counted; a recovery code works once only; reset is audited — `account-security.test.js` (also: a code is taken once, the challenge isn't a session, unknown / Deleted → 404); every back-office test signs in through both steps (`ctx.signInSuperAdmin`)

### 4 · Refresh tokens in HttpOnly cookies + CSP
- [x] API: refresh endpoints (staff, back office, player) set the refresh token as an HttpOnly, Secure, `SameSite` cookie scoped to the refresh path, and read it from the cookie; access tokens stay in memory — `utils/refreshCookie.js`: `dgs_staff_refresh` (`/api/v1/admin/auth`), `dgs_backoffice_refresh` (`/api/v1/backoffice/auth`), `dgs_player_refresh` (`/api/v1/player/session`), `__Secure-` prefixed when Secure; SameSite `strict` by default (`COOKIE_SAME_SITE`), optional `COOKIE_DOMAIN`. Replies carry only the refresh token's `expiresAt`. The mobile app's player session (`forApp` sign-in codes, an `app` claim on its refresh token) still gets and sends its token in the body. Access tokens: kept in memory in the player apps; the Admin and back-office stores still keep the 15-minute access token (not the refresh token) so a reload stays signed in
- [x] `front/src/store/authStore.js` and `backofficeStore.js`: stop persisting `refreshToken` to `localStorage` — also front's `playerStore.js` (a `signedIn` flag); a token left by an older version is written away on load
- [x] `web-app/src/store/playerStore.js`: same; keep BUG-015's cross-tab single refresh (Web Locks) working with the cookie — a `signedIn` flag with the same write guard and storage / pageshow sync; `acrossTabs` + `refreshSettled` kept; front's Admin / back-office refresh now also takes a Web Lock and first reads the access token another tab stored
- [x] CSRF still holds for the cookie-based refresh (existing CSRF token or `SameSite` + origin check) — staff and back office keep the double-submit CSRF token on login / refresh / logout; the player routes (no CSRF token) need SameSite plus a trusted `Origin` (`trustedOrigin`); every cookie is path-scoped so no other route ever receives it
- [x] nginx (runbook): `Content-Security-Policy` for `front/` and `web-app/` — `script-src 'self'`, Sentry and Google sign-in origins allowed, `frame-ancestors 'none'` — runbook §5 nginx; the inline theme / splash scripts moved to `front/public/boot.js` and `web-app/public/theme.js` (the store key from a meta tag); Google sign-in is a full-page redirect, Sentry and the box live views are under `connect-src https: wss:`
- [x] Tests: refresh by cookie works; a body refresh token is refused after the switch; sign-out clears the cookie — `account-security.test.js`, `player-sign-in.test.js`, `app-sign-in.test.js` (the app's body token still works, a web one in the body doesn't); the test helpers read the cookies

### 5 · Suspended company: finish, then stop
- [x] `middlewares/deviceAuth.middleware.js`: load the venue's company status onto the request; never answer 401 for a suspension (a 401 un-enrols the box, see BUG-037) — `req.device.companyActive`; `companySuspendedReply()` = 403 `COMPANY_SUSPENDED` + `Retry-After: 300`
- [x] Device API while suspended: no new game/session start and no new jobs handed out (`COMPANY_SUSPENDED`, 403); a game already recording can still end, finish its video and open/complete its Drive upload; heartbeats still accepted — `/jobs` still hands out the videos of games already played and answers 403 only when there's nothing left (no long-poll); `/config` still served, with `companySuspended: true`; `gameStart.js` `bookCourt` refuses a suspended company's court, so booking check-in (player or staff) gets 403
- [x] `pairedAppAuth.middleware.js` + `/pair/*`: no new pairing for a suspended company's venues; a device paired to a game already running keeps it until that game ends — a device whose game hasn't started gets 403 (still paired, works again on reactivation); `/pair/app` and `/pair/enroll` with the right key → 403 `COMPANY_SUSPENDED` (the box retries every 5 min; a wrong key is still a 400)
- [x] Box: on `COMPANY_SUSPENDED`, keep its enrolment and cached config, finish in-progress work, poll slowly, resume when the company is active again — `edge/src/api.js` `isSuspended` (retryable, never a revocation), `jobs.js` waits ≥ 5 min (or a longer `Retry-After`) and logs the pause once each way, `sync.js` logs `/config`'s flag
- [x] Tests: suspended → new start and new jobs refused, box row unchanged; running game ends and its Drive upload opens; reactivated → works again — `account-security.test.js`, `company-enroll-keys.test.js`; edge `api.test.js`, `jobs.test.js`, `drive.test.js`

## Acceptance

- [x] Many wrong passwords slow down tries but never lock the real person out — 2026-12-03 live (Admin and back office sign-in): 4 wrong tries → 401, the 5th → 429 `LOGIN_SLOW_DOWN` with `Retry-After: 1`, then 2…; the Owner's wrong try cleared by the next right one. The right password after ten wrong ones (once the wait passes) by the API test — dev has one staff account
- [x] Unknown, wrong-password and deactivated sign-ins show the same message — browser 2026-12-03: unknown email and wrong password both "Invalid email or password" (401 `INVALID_CREDENTIALS`); deactivated by the API test (no deactivated account in dev)
- [x] Taken email at another company → neutral message — by the API test ("gets a neutral answer, and nothing is made"); dev has one company, so not seen in the browser
- [ ] Super admin needs the authenticator code; reset by another super admin works — API tests pass (code required, each code once, recovery code once with the count left, reset by another super admin); not tried in the browser: the dev database has no super admin (`npm run db:setup` makes it)
- [ ] No refresh token in local storage for any app; two-tab sign-in, stay-signed-in and sign-out still work — browser 2026-12-03, **Admin and player app pass**: storage holds only the access token / signed-in flag; `dgs_staff_refresh` / `dgs_player_refresh` HttpOnly, path-scoped, SameSite Strict; a second tab and a reload stay signed in, sign-out in one tab signs the other out and clears the cookie. Back office still to try (dev has no super admin yet)
- [x] CSP blocks a script from another origin — 2026-12-03: a `front/` build served with the runbook's exact header: the app renders (`/`, `/admin`, `/backoffice`); a script from `https://example.com` refused (`script-src-elem`) and an inline `<script>` doesn't run. zod's JIT check logs a caught `eval` report on `/admin` — harmless
- [ ] Suspended company: the game in progress finishes and reaches Drive; nothing new starts; reactivating brings it back — needs a recording box and a connected Drive

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [x] `cd edge && npm run lint && npm test` passes (only if part 5 changes the box)
- [x] Migration applied, or noted as pending for deploy — `061_account_security.sql` pending (deploy with `--migrate`)
- [x] Changelog entry added (`ref: CR-056`, impact `major` — everyone signs in again; super admins set up an authenticator) — `docs/changelog/unpublished/2026-12-03-account-security.md`
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
