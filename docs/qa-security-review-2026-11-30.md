# QA and security review — 2026-11-30

A full QA of `front/` (Admin portal, back office, public pages) and `web-app/` (player app), with
a security review of both and of the API routes they call. Bugs are logged one per folder in
[`bug-reports/`](bug-reports/); this note indexes them and lists hardening work that isn't a bug
on its own.

**Method:** the code was read against the API's controllers, validators and middlewares;
public GET endpoints were probed on a local server; pages were rendered in headless Chrome at
360, 390 and 1440 px. Google sign-in, online payment and a staff login weren't available
locally, so signed-in and payment flows were checked by reading code. Every bug below was traced
in code before it was logged; BUG-017 is still a hypothesis until it's tried in a browser.

## Status

All 17 bugs are **Fixed** on branch `fix/qa-2026-11-30` (PLAN-010,
[plans/PLAN-010-qa-bug-fixes](plans/PLAN-010-qa-bug-fixes/plan.md)), with API tests for the
security and data fixes. Still to do by hand: try the flows in a browser / on a phone (staff
sign-out and permissions, Account Settings save, the game page's Save preview, booking pay and
check-in, player sign-in with two tabs) and set each bug to `Verified`. The hardening items
below are not part of PLAN-010.

## Round 2 (same day, on the fix branch)

**Status:** all round-2 bugs and the six reopened ones are Fixed on `fix/qa-2026-11-30` (PLAN-010
phase 7). New migrations 056 and 057 — run `npm run db:migrate` when deploying.

The same four passes re-ran on `fix/qa-2026-11-30`. Most fixes hold, and nothing new is critical.
Reopened: BUG-012, BUG-014, BUG-015, BUG-018, BUG-023 and BUG-027, whose fixes had gaps or caused
regressions (see each bug's "Reopened" section). New:

| Bug | Severity | What |
| --- | --- | --- |
| [BUG-028](bug-reports/BUG-028-money-two-decimals-rejects-prices/bug.md) | High | Prices like ₱19.99 / ₱149.95 refused as "more than 2 decimals" |
| [BUG-029](bug-reports/BUG-029-preview-then-save-different-stretch/bug.md) | Medium | Preview, then Save, saves a different stretch |
| [BUG-030](bug-reports/BUG-030-deleted-court-rate-blocks-settings/bug.md) | Medium | A deleted court's rate or closure blocks saving Booking settings |
| [BUG-031](bug-reports/BUG-031-venue-edit-loses-address-parts/bug.md) | Medium | Venue edit can drop the barangay / city (hypothesis) |
| [BUG-032](bug-reports/BUG-032-sign-in-long-return-path-400/bug.md) | Low | Sign-in with 9+ picked hours shows a raw error |
| [BUG-033](bug-reports/BUG-033-profile-next-crashes-page/bug.md) | Low | A crafted Profile link crashes the page |
| [BUG-034](bug-reports/BUG-034-removed-club-member-rejoins/bug.md) | Low | A removed club member can rejoin (needs a decision) |
| [BUG-035](bug-reports/BUG-035-admin-minor-issues-round-2/bug.md) | Low | 11 minor Admin issues |
| [BUG-036](bug-reports/BUG-036-player-pages-minor-issues-round-2/bug.md) | Low | 7 minor player-page issues |

New hardening notes from round 2:
- A Users-write holder can still suspend, delete, demote or restrict staff who outrank them
  (BUG-012 only stops *raising* access) — consider "can't manage anyone above your level".
- `DELETE /api/v1/upload/file` has no `checkPermission`: any staff account can delete its own
  company's images, including other venues' logos.
- `callerLevels` counts inactive permissions while `checkPermission` doesn't — harmless today.
- `GET /player/play/hostable-bookings` returns the raw `venueId` in `group` to the booking's own
  player — hash it like the other keys.
- The profile can't keep a pre-BUG-013 flat-folder image (the venue logo has a fallback).

## Bugs logged

| Bug | Severity | Area | What |
| --- | --- | --- | --- |
| [BUG-011](bug-reports/BUG-011-staff-session-survives-sign-out/bug.md) | Critical | API + Admin | A staff refresh token works as an access token for 7 days; Logout doesn't revoke it |
| [BUG-012](bug-reports/BUG-012-staff-grant-themselves-permissions/bug.md) | Critical | API | Staff with Users / Roles write can grant themselves every permission |
| [BUG-013](bug-reports/BUG-013-staff-delete-other-company-files/bug.md) | Critical | API | Any staff account can delete another company's uploaded files |
| [BUG-014](bug-reports/BUG-014-profile-save-deletes-phone/bug.md) | High | Admin | Saving Account Settings deletes your phone number |
| [BUG-015](bug-reports/BUG-015-two-tabs-sign-player-out/bug.md) | High | Player app | Two open tabs sign the player out everywhere |
| [BUG-016](bug-reports/BUG-016-save-preview-reloads-every-second/bug.md) | High | Game page | Save preview reloads every second and never plays |
| [BUG-017](bug-reports/BUG-017-open-redirect-sign-in-go-back/bug.md) | Medium | Both | Sign-in page's Go back link can open another site (hypothesis) |
| [BUG-018](bug-reports/BUG-018-player-sign-in-login-csrf/bug.md) | Medium | API + Player app | Login CSRF on the web Google sign-in |
| [BUG-019](bug-reports/BUG-019-booking-page-wrong-order-amount/bug.md) | Medium | Booking | Multi-court booking shows one court's price; checkout charges the order |
| [BUG-020](bug-reports/BUG-020-check-in-button-never-appears/bug.md) | Medium | Booking, Open Play | Check-in button / Live state never appear on a page left open |
| [BUG-021](bug-reports/BUG-021-failed-payment-checking-forever/bug.md) | Medium | Booking | A failed / cancelled payment shows "Checking your payment…" until the hold expires |
| [BUG-022](bug-reports/BUG-022-hosted-paid-session-missing/bug.md) | Medium | Open Play | A player-hosted session with a fee is missing from the list |
| [BUG-023](bug-reports/BUG-023-page-blanks-on-failed-refresh/bug.md) | Medium | Game page | One failed refresh blanks the page and resets the live view |
| [BUG-024](bug-reports/BUG-024-admin-booking-pickers-stale/bug.md) | Medium | Admin | Booking pickers stale after court / venue / refund changes |
| [BUG-025](bug-reports/BUG-025-permissions-drawer-stuck-unsaved/bug.md) | Medium | Admin | Manage permissions stays "unsaved" after a discard |
| [BUG-026](bug-reports/BUG-026-admin-portal-minor-issues/bug.md) | Low | Admin | 12 minor issues (labels, counts, filters, time zones, error text) |
| [BUG-027](bug-reports/BUG-027-player-pages-minor-issues/bug.md) | Low | Player pages | 10 minor issues (error text, stale lists, silent failures) |

Suggested order: BUG-011, 012, 013 (security), then 014 (data loss), then 015 / 016.

## Hardening (not bugs on their own)

- **Run the API behind its proxy only.** `trust proxy` is `1` (`back/server/config/express.js:31`)
  and every rate limiter keys on `req.ip`, so anyone who reaches Node directly (port 4021 open,
  venue LAN) can rotate `X-Forwarded-For` to dodge IP limits (staff login spraying, `/public/games/:payCode`,
  `/pair/app`) and forge audit-trail IPs. Bind the API to 127.0.0.1 (or trust only the proxy's
  address). Safe as long as the only way in is the proxy, which overwrites the header.
- **`NODE_ENV` must be `production` in production.** `back/ecosystem.config.cjs` defaults to
  `development`; then CORS reflects any origin with credentials, errors carry stack traces, and
  `PAYMENT_SANDBOX=true` would let a player "pay" for free. Always start pm2 with
  `--env production`, or make the default `production`.
- **Tokens in localStorage, no CSP.** Staff, back-office and player access and refresh tokens are
  in localStorage on origins without a Content-Security-Policy. Prefer an in-memory access token
  with an HttpOnly refresh cookie, and add a CSP. Most important together with BUG-011.
- **Sentry sees credential URLs.** Page URLs with tokens in the path (`/booking/:manageToken`,
  `/s/:shareToken`, `/book/:bookingToken`, `/signed-in?code=`) go to Sentry; scrub them in
  `beforeSend` / `beforeSendTransaction` (`front/src/config/sentry.js`, and web-app's).
- **Legacy pay codes.** 6 characters from 31 (~8.9×10⁸), 10 tries per minute per IP, no expiry; a
  hit returns the game's share link. Only older unpaid games have them (CR-039). Retire them, or
  return just found/paid, and add a per-code attempt cap.
- **Public game page leaks IDs.** Its live and preview links carry the court's business ID and
  the recorder box's LAN host and port (`back/server/src/utils/sessionDevices.js:187-200,222-232`),
  against the "no business IDs on public routes" rule.
- **TV board shows first names** for Open Play (`board.controller.js:105-125`); CR-038 said no
  names. Confirm with the product owner whether that's intended.
- **Idempotency cache.** Keyed without method and path, replayed before the auth check, and it
  keeps manage / invite links in plain text for 24 h.
- **Smaller ones.** No guess limit on `PUT /admin/auth/me/password`'s current password; the
  production CSRF-secret check rejects only the built-in default, not the `CHANGE_THIS_…`
  placeholder; the Drive callback's `?reason=` is shown as toast text (map it to fixed
  messages); the app's `dgsports://` scheme can be claimed by another app (App Links would
  close that).

## Checked and sound

No XSS found (no `dangerouslySetInnerHTML` or markdown; `decodeHTML` output is rendered as
text; every `href` / `src` from API data is server-built). No cross-company read by ID in the
Admin controllers; every player route is scoped to the signed-in player; public tokens are
16–32 random bytes and bogus ones 404; the Xendit webhook compares its token in constant time
and reads the invoice back; signed upload links use a constant-time HMAC; client bundles carry
only non-secret `VITE_*` values. The server-side sign-in return check (`safeReturnPath`)
rejected every probe.

## Also found and fixed during the review

- Local `.env` files had Windows `ipconfig` help text written into every URL (`APP_URL`,
  `FRONTEND_URL`, `ALLOWED_ORIGINS`, `VITE_API_URL`, the app's and the box's API URL) — from
  running `./run-mac.sh` on Windows. Repaired; `run-mac.sh` now refuses to run on Windows, and both
  run scripts refuse to write anything but a private IPv4 into the `.env` files.
- `CLAUDE.md` still describes `POST /admin/booking-settings/:venueId/confirm-week` (CR-043), which
  CR-048 removed — the docs are out of date, not the code.
