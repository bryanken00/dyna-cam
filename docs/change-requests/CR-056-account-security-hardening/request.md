# CR-056 · Account security hardening

> **Status:** In progress · **Requested:** 2026-12-03 · **Requested by:** bryanken00, DGSI · **Size:** L
> **Checklist:** [checklist.md](checklist.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) · **Related:** [system review 2026-12-03](../../system-review-2026-12-03.md), [PLAN-008](../../plans/PLAN-008-multi-company-saas/plan.md), [PLAN-006](../../plans/PLAN-006-player-google-sign-in/plan.md), [qa-security-review-2026-11-30](../../qa-security-review-2026-11-30.md) (hardening left open)

## Requested change

Make staff, super admin and player accounts harder to attack:

1. A stranger who knows a staff email can't lock that person out, and sign-in replies don't tell
   them whether the account exists or is deactivated.
2. Adding a staff user doesn't reveal that the email is already used at another company.
3. Super admins (who control every company) sign in with a second step — an authenticator app code.
4. Sign-in sessions can't be stolen by a script running in the page: the long-lived part of the
   sign-in is kept where page scripts can't read it, and the web apps only run scripts from our
   own sites.
5. When a company is suspended, its recorder boxes **finish what's in progress, then stop**: a game
   already recording finishes and its video still goes to the court's Drive, but no new game
   starts and the box takes no new work; paired courtside devices can't be paired again.

## Today

1. Five wrong passwords lock a staff account for 15 minutes, and anyone can repeat that. A
   deactivated account gets its own message, and a locked one a different status.
2. Creating a user with an email used at any company says "A user with this email already exists".
3. Super admins sign in with email and password only.
4. Staff, super admin and player sign-ins (including the 7- to 30-day refresh) are kept in the
   browser's local storage, which any script on the page can read. The web apps send no
   Content-Security-Policy.
5. A suspended company's staff can't sign in, but its boxes keep recording and getting jobs, and
   its paired devices keep working.

## Why

The review found no critical holes, but these are the remaining ways an account could be taken
over or a staff member locked out on purpose. Super admins are the most valuable target in the
platform.

## Scope

**In**

- Progressive delay instead of a hard lock; one generic sign-in failure message
- A neutral message for a taken email when adding users
- TOTP two-step sign-in for super admins (authenticator app; set up, sign in, 10 one-time recovery codes, reset by another super admin)
- Refresh tokens in HttpOnly cookies for the Admin portal, the back office and the player app; a CSP for both web apps
- Suspended company → boxes and paired devices finish what's in progress, then stop

**Out**

- Two-step sign-in for company staff (could follow, per company setting)
- Changes to Google sign-in for players beyond where the refresh token is kept
- The mobile app (`app/`) — it keeps tokens in `expo-secure-store` already

## Acceptance criteria

- Ten wrong passwords for a staff email slow further tries but never stop the real person from signing in with the right password a minute later.
- A wrong email, a wrong password and a deactivated account all show the same sign-in message.
- Adding a staff user with an email used at another company shows a message that doesn't say where.
- A super admin can't open the back office without the code from their authenticator app; another super admin can reset it.
- After signing in, the browser's local storage holds no refresh token for any of the three apps; signing in, staying signed in for days, and signing out still work in two tabs.
- A script injected from another site is blocked by the browser (CSP).
- A suspended company's box finishes the game it's recording and uploads it, then starts nothing new; no new device can be paired; reactivating the company brings everything back.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Admin and back-office login; back-office profile (set up / reset the authenticator); Admin → Users error text; player sign-in unchanged visually |
| Data | `platform_admins` gains TOTP secret (encrypted) and recovery fields — migration; refresh tokens unchanged in the DB |
| Build / rollout | Recorder box update so a box treats `COMPANY_SUSPENDED` as a pause (old boxes just see refusals and retry; none un-enrol); API, `front/`, `web-app/` deploy together (cookie refresh needs both sides); web server (nginx) adds the CSP header; the API and both apps are on the same main domain in production (confirmed), so `SameSite=Lax` cookies work |
| Permissions | None |
| Existing users | **Breaking:** everyone is signed out once when refresh tokens move to cookies; super admins must set up an authenticator on their next sign-in; a suspended company's boxes stop after the game in progress → `major` |
| Size | L — five pieces; the cookie move is the largest (three apps, cross-tab refresh from BUG-015 must keep working) |

## Open questions

- [x] Suspended company's boxes and paired devices? **Finish what's in progress, then stop** — the game recording finishes and uploads to Drive; no new game, no new jobs, no new pairing (owner, 2026-12-03).
- [x] Taken email message? **Generic: "This email can't be used — ask the person for another."** (default taken 2026-12-03).
- [x] Same main domain in production? **Yes** — admin, player app and API are subdomains of one domain (owner, 2026-12-03).
- [x] Super admin recovery? **Authenticator app + 10 one-time recovery codes**, and another super admin can still reset it (owner, 2026-12-03).

## Revisions

- 2026-12-03 — Built (all five parts, with tests). The back office's first step answers 200
  `{ totpRequired, setupRequired, challenge }` rather than a `TOTP_REQUIRED` error; the refresh
  cookies default to `SameSite=Strict` (`COOKIE_SAME_SITE`), which works on the one main domain;
  the mobile app's player session keeps its refresh token in the body (it has no cookies), told
  apart by its sign-in code. Acceptance in the browser is still to do.

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-03 | Approved with PLAN-011; breaking change accepted (`major`) |
