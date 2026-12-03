# CR-056 · Account security hardening — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered (suspended company's boxes; domains for cookies)

## Build

### 1 · Sign-in lockout and messages
- [ ] `back/server/src/utils/loginLockout.js`: replace the hard lock with a progressive delay per account (e.g. 0, 1, 2, 4 … s, capped) plus the per-IP limiter; no 423
- [ ] `auth.controller.js` login (`:176-219`): the same 401 "Invalid email or password" for unknown, deactivated (`:186-191`) and wrong-password cases; dummy hash on every failure path
- [ ] Back-office login: the same treatment
- [ ] Tests: deactivated and unknown accounts get identical replies; the right password works after many wrong ones

### 2 · Users: taken email
- [ ] `admin/users.controller.js:196`: if the email belongs to this company, keep today's message; otherwise a neutral one that doesn't confirm another company
- [ ] Test: another company's email → neutral message, nothing created

### 3 · Super admin two-step sign-in
- [ ] Migration: `platform_admins.totpSecret` (encrypted with `secretBox`), `totpEnabledAt`, recovery code hashes
- [ ] Back-office login returns `TOTP_REQUIRED` with a short-lived challenge; `POST /backoffice/auth/totp` verifies the 6-digit code (±1 step, rate-limited)
- [ ] First sign-in after rollout forces set-up (QR + confirm code) and shows 10 one-time recovery codes once (stored hashed); a recovery code signs in once instead of the 6-digit code; another super admin can reset it (audited in `platform_audit_trail`)
- [ ] `front/` back-office login and profile screens
- [ ] Tests: no code → refused; wrong code → refused and counted; a recovery code works once only; reset is audited

### 4 · Refresh tokens in HttpOnly cookies + CSP
- [ ] API: refresh endpoints (staff, back office, player) set the refresh token as an HttpOnly, Secure, `SameSite` cookie scoped to the refresh path, and read it from the cookie; access tokens stay in memory
- [ ] `front/src/store/authStore.js` and `backofficeStore.js`: stop persisting `refreshToken` to `localStorage`
- [ ] `web-app/src/store/playerStore.js`: same; keep BUG-015's cross-tab single refresh (Web Locks) working with the cookie
- [ ] CSRF still holds for the cookie-based refresh (existing CSRF token or `SameSite` + origin check)
- [ ] nginx (runbook): `Content-Security-Policy` for `front/` and `web-app/` — `script-src 'self'`, Sentry and Google sign-in origins allowed, `frame-ancestors 'none'`
- [ ] Tests: refresh by cookie works; a body refresh token is refused after the switch; sign-out clears the cookie

### 5 · Suspended company: finish, then stop
- [ ] `middlewares/deviceAuth.middleware.js`: load the venue's company status onto the request; never answer 401 for a suspension (a 401 un-enrols the box, see BUG-037)
- [ ] Device API while suspended: no new game/session start and no new jobs handed out (`COMPANY_SUSPENDED`, 403); a game already recording can still end, finish its video and open/complete its Drive upload; heartbeats still accepted
- [ ] `pairedAppAuth.middleware.js` + `/pair/*`: no new pairing for a suspended company's venues; a device paired to a game already running keeps it until that game ends
- [ ] Box: on `COMPANY_SUSPENDED`, keep its enrolment and cached config, finish in-progress work, poll slowly, resume when the company is active again
- [ ] Tests: suspended → new start and new jobs refused, box row unchanged; running game ends and its Drive upload opens; reactivated → works again

## Acceptance

- [ ] Many wrong passwords slow down tries but never lock the real person out
- [ ] Unknown, wrong-password and deactivated sign-ins show the same message
- [ ] Taken email at another company → neutral message
- [ ] Super admin needs the authenticator code; reset by another super admin works
- [ ] No refresh token in local storage for any app; two-tab sign-in, stay-signed-in and sign-out still work
- [ ] CSP blocks a script from another origin
- [ ] Suspended company: the game in progress finishes and reaches Drive; nothing new starts; reactivating brings it back

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] `cd edge && npm run lint && npm test` passes (only if part 5 changes the box)
- [ ] Migration applied, or noted as pending for deploy
- [ ] Changelog entry added (`ref: CR-056`, impact `major` — everyone signs in again; super admins set up an authenticator)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
