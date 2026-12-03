# PLAN-010 · Fix the bugs from the 2026-11-30 QA and security review

> **Status:** Done · **Created:** 2026-11-30 · **Owner:** bryanken00 · **Checklist:** [checklist.md](checklist.md)
> **Related:** [QA and security review](../../qa-security-review-2026-11-30.md) · BUG-011 – BUG-027 · [PLAN-008](../PLAN-008-multi-company-saas/plan.md) (company scoping) · [PLAN-006](../PLAN-006-player-google-sign-in/plan.md) (player sign-in) · [PLAN-003](../PLAN-003-court-booking/plan.md) (booking, payments)

## Goal

Close every bug the 2026-11-30 review logged (BUG-011 – BUG-027) on one branch,
`fix/qa-2026-11-30`, in priority order: the three security holes first, then data loss, then the
broken flows, then the minor issues, so `main` can take each phase as soon as it's tested.

## Context

The review ([qa-security-review-2026-11-30.md](../../qa-security-review-2026-11-30.md)) read
`front/`, `web-app/` and the API routes they call, and logged 17 bugs. Each has its own
`bug.md` (cause, with file links) and `fix.md` (checklist). This plan is the order and the shared
design decisions; the per-bug details stay in the bug folders, and each bug's `fix.md` is ticked
as it lands.

| Phase | Bugs | Why this order |
| --- | --- | --- |
| 1 · Security | [BUG-011](../../bug-reports/BUG-011-staff-session-survives-sign-out/bug.md), [012](../../bug-reports/BUG-012-staff-grant-themselves-permissions/bug.md), [013](../../bug-reports/BUG-013-staff-delete-other-company-files/bug.md) | Critical: a sign-out-proof staff session, self-granted permissions, cross-company file deletion |
| 2 · Data loss and broken features | [014](../../bug-reports/BUG-014-profile-save-deletes-phone/bug.md), [015](../../bug-reports/BUG-015-two-tabs-sign-player-out/bug.md), [016](../../bug-reports/BUG-016-save-preview-reloads-every-second/bug.md) | High: a phone wiped on save, players signed out everywhere, Save preview unusable |
| 3 · Player sign-in | [017](../../bug-reports/BUG-017-open-redirect-sign-in-go-back/bug.md), [018](../../bug-reports/BUG-018-player-sign-in-login-csrf/bug.md) | Medium security: open redirect, login CSRF |
| 4 · Booking and Open Play | [019](../../bug-reports/BUG-019-booking-page-wrong-order-amount/bug.md), [020](../../bug-reports/BUG-020-check-in-button-never-appears/bug.md), [021](../../bug-reports/BUG-021-failed-payment-checking-forever/bug.md), [022](../../bug-reports/BUG-022-hosted-paid-session-missing/bug.md) | Medium: money shown wrong, check-in never appears, a failed payment looks pending, hosted sessions hidden |
| 5 · Resilience and Admin | [023](../../bug-reports/BUG-023-page-blanks-on-failed-refresh/bug.md), [024](../../bug-reports/BUG-024-admin-booking-pickers-stale/bug.md), [025](../../bug-reports/BUG-025-permissions-drawer-stuck-unsaved/bug.md) | Medium: one bad poll blanks a page, stale pickers, a stuck drawer |
| 6 · Minor issues | [026](../../bug-reports/BUG-026-admin-portal-minor-issues/bug.md), [027](../../bug-reports/BUG-027-player-pages-minor-issues/bug.md) | Low: 22 small items, one at a time |

## Approach

### Phase 1 · Security

- **BUG-011 · Staff session after sign-out.** The passport JWT strategy
  (`back/server/src/middlewares/passport.jwt.config.js`) refuses any payload whose `type` isn't
  `"access"`. The Admin portal's Logout (`front/src/components/layout/BasicLayout.jsx`) calls the
  existing `useLogoutAdmin` mutation (revokes the refresh token on the server) before resetting,
  as the back office's Logout already does. Existing sessions keep working: real access tokens
  already carry `type: "access"`.
- **BUG-012 · Self-granted permissions.** One helper in `utils/` (e.g. `permissionGuard.js`) used by
  `user-permissions.controller.js` (single + bulk), `roles.controller.js` (update) and
  `users.controller.js` (create / update role):
  - a staff member can't change their own account's overrides, or the role they hold;
  - nobody can grant a module above the level they hold themselves (`none < read < write`, the
    ranking `checkPermission` already uses); the Owner is exempt;
  - an unknown `permissionId` is a 400.
  The UI hides Manage permissions on your own row and disables levels above your own.
- **BUG-013 · Cross-company files.** New general uploads are written to
  `uploads/admin/images/{companyId}/` (`controllers/v1/upload/upload.controller.js`).
  `canAccessUpload()` (`utils/file/uploads.js`) allows: your own avatar / signature; images under
  your company's folder; and nothing in `clips/` or `snapshots/` (they have their own lifecycle and
  are never deleted through `DELETE /upload/file`). Files already in the flat `images/` folder
  (before this fix) can't be deleted through the route, and can be saved on a record only if that
  exact path is already on one of the caller's company's records (checked in the controller that
  saves it). No schema change.

### Phase 2 · Data loss and broken features

- **BUG-014.** Account Settings loads the profile with `GET /auth/me` (`getMeApi`) and fills the
  form from it; `PUT /auth/me` leaves `phone` / `imageUrl` unchanged when the field is absent
  (only `""` / `null` clears); the store merges the reply instead of replacing `userData`, so the
  role and company stay in the account menu.
- **BUG-015.** `web-app/src/store/playerStore.js` listens for `storage` events and adopts another
  tab's tokens; `services/api/public/player.js` re-reads storage right before refreshing and runs
  one refresh at a time across tabs (Web Locks API, with the existing in-tab promise as the
  fallback); a refresh that finishes after sign-out is dropped. The API stays strict on reuse.
- **BUG-016.** The preview gets the length of the stretch that was signed when Preview was tapped
  (frozen in state), and `PreviewPlayer` keeps the stop-at-end length in a ref, not in the effect's
  dependencies. In the error state the `<video>` stays mounted under the message so Preview again
  works.

### Phase 3 · Player sign-in

- **BUG-017.** Both `SignedIn` pages share the API's rule: a `next` is accepted only if its path
  matches `^/[A-Za-z0-9_/-]*$`, has no `//`, and starts with one of the player roots; else
  `/me/games`. Tried in a browser before and after (the bug is still a hypothesis).
- **BUG-018.** `/auth/google/start` sets an HttpOnly, `SameSite=Lax`, 10-minute nonce cookie
  (`cookie-parser` is already mounted) and puts its hash in the encrypted `state`; `/callback`
  refuses a sign-in whose cookie doesn't match. The app flow (`?app=1`) keeps its PKCE-style
  verifier and is exempt from the cookie.

### Phase 4 · Booking and Open Play

- **BUG-019.** The booking page reply (`GET /public/bookings/:manageToken`) adds `order:
  { code, total, bookings: [{ court, startAt, endAt, price }] }` when the booking has an
  `orderId`; both booking pages show the order total on Pay / Pay again and list its courts.
- **BUG-020.** The booking hooks schedule a refetch at the next boundary the page cares about
  (`checkInFrom`, the end, the cut-off) and refetch on window focus; the Open Play session refetches
  at its start and every 30 s while Live.
- **BUG-021.** Xendit's `failure_redirect_url` gets `?checkout=failed`; both booking pages treat
  `failed` (and `done` once a poll finds it still unpaid) as not paid — Pay again with the deadline
  — and drop the query parameter once read.
- **BUG-022.** `payable()` keeps player-hosted sessions (their fee is paid to the host).

### Phase 5 · Resilience and Admin

- **BUG-023.** Session, Booking and Clip (front) and the player app's Booking page show the error
  state only when there's no data; with cached data they keep the page and show a small
  "Reconnecting…" note.
- **BUG-024.** Court and venue mutations also invalidate `["bookings"]`, `["bookingSettings"]` and
  `["payments","options"]`; refunds invalidate `["bookings"]`; closures invalidate `["payments"]`.
- **BUG-025.** The permissions drawer clears `hasChanges` when it opens for a user and on Discard.

### Phase 6 · Minor issues

Each line of [BUG-026](../../bug-reports/BUG-026-admin-portal-minor-issues/fix.md) and
[BUG-027](../../bug-reports/BUG-027-player-pages-minor-issues/fix.md) is fixed and ticked on its
own; the fix for each is in its line.

### Shared rules

- Every API change gets a test in `back/tests/` (the security ones: the refused case **and** that
  the allowed case still works); `npm run lint` and `npm test` before each phase is called done.
- `front/` and `web-app/`: `npm run lint && npm run build`; screens checked at 390 px and 1440 px.
- Each bug's `fix.md` is ticked as it lands; when a bug is done its status goes to `Fixed` and it
  gets its own changelog entry (`type: fixed`, `ref: BUG-NNN`).
- One commit per bug (or per phase for the minor items), so `main` can take phases one by one.

### Alternatives considered

- **An `uploads` table recording each file's company (BUG-013):** cleaner for old files, but needs a
  migration and a backfill of every stored path; the company folder fixes every new upload with no
  schema change. Revisit if old shared images turn out to matter.
- **Separate JWT audiences for refresh tokens (BUG-011):** also works, but would sign every staff
  member out once at deploy; checking `type` doesn't.
- **A grace window for a just-rotated player refresh token (BUG-015):** fixes the symptom on the
  server but weakens reuse detection; syncing the tabs fixes the cause.

## Affected areas

| Area | Files / tables | Change |
| --- | --- | --- |
| API · auth | `middlewares/passport.jwt.config.js`, `controllers/v1/auth/auth.controller.js`, `controllers/v1/auth/google.controller.js`, `utils/googleSignIn.js` | Token type check; `PUT /me` keeps absent fields; sign-in nonce cookie |
| API · permissions | `controllers/v1/admin/user-permissions.controller.js`, `roles.controller.js`, `users.controller.js`, new `utils/permissionGuard.js` | No self-edit, no grant above your own level |
| API · uploads | `controllers/v1/upload/upload.controller.js`, `utils/file/uploads.js`, record controllers that save upload paths | Company folders; tighter `canAccessUpload` |
| API · booking / Open Play | `controllers/v1/public/booking.controller.js`, `utils/bookingPayments.js`, `lib/payments/xendit.js`, `controllers/v1/public/open-play.controller.js` | Order total; failure redirect; hosted sessions listed |
| Admin portal | `components/layout/BasicLayout.jsx`, `pages/Admin/AccountSettings`, `pages/Admin/UserManagement/Users`, `services/requests/admin/{courts,venues,payments,closures}.js`, BUG-026's pages | Logout, profile load, drawer, cache invalidation, minor issues |
| Main app public pages | `pages/Public/{Session,Booking,Clip,SignedIn}`, `services/requests/public/*` | Preview, error state, check-in refresh, payment state, redirect check |
| Player app | `store/playerStore.js`, `services/api/public/player.js`, `pages/Public/{Booking,OpenPlaySession,SignedIn}`, `services/requests/public/*`, BUG-027's pages | Tab sync, booking page, refresh timing, redirect check, minor issues |
| Database | — | No schema change planned |
| Permissions | — | No new permission rows |

## Out of scope

- The hardening items in the review note (proxy-only API, pm2 `NODE_ENV`, tokens out of
  localStorage + CSP, Sentry URL scrubbing, retiring legacy pay codes, IDs in the public game
  page's live links, idempotency cache keys, password-change guess limit). Each becomes its own CR
  if wanted — see Open questions.
- Moving files already in the flat `uploads/admin/images/` folder into company folders.
- The mobile app (`app/`) and the recorder box (`edge/`).

## Risks

- **Phase 1 changes who can do what in Admin:** a manager used to editing their own overrides will
  be refused. Mitigation: a clear message ("Ask another admin or the Owner"), and the Owner is
  unaffected.
- **Old venue logos in the flat folder (BUG-013):** a company re-saving a venue with its existing
  logo must still work. Mitigation: the "already on one of your records" rule; a test for it.
- **Nonce cookie and in-app browsers (BUG-018):** some in-app browsers drop cookies between
  redirects. Mitigation: the app uses its own flow (`?app=1`, exempt); a missing cookie on the web
  sends the player back to try again rather than failing silently.
- **Tab sync (BUG-015):** the Web Locks API isn't in every old browser. Mitigation: fall back to
  re-reading storage before refreshing, which fixes most cases on its own.

## Open questions

- [x] BUG-012: staff with Users write may edit **other** staff's overrides up to their own level (default taken — not answered).
- [x] BUG-018: no cookie in the end — see Revisions; nothing extra is required of the browser beyond sessionStorage.
- [ ] Should any hardening item from the review be added (Sentry scrubbing, pm2 `NODE_ENV` default)? Left out for now.
- [x] Merge to `main` phase by phase, or once at the end? **Once at the end:** `fix/qa-2026-11-30` (phases 1–7) was merged into `main` in one merge, `6a4cc22`, on 2026-12-01.

## Revisions

- 2026-11-30: Created, on branch `fix/qa-2026-11-30`.
- 2026-11-30: Approved ("implement this") without answers to the open questions; the defaults in
  the plan were taken. Built phases 1–6. Changes from the approach above:
  - **BUG-018:** a per-tab secret instead of a nonce cookie. The web page sends it as `bind` to
    `/auth/google/start`; the API keeps its hash as the sign-in code's challenge (the column the
    app flow already uses) and the `/signed-in` page redeems the code with it. A cookie would have
    broken sign-in wherever `/start` (the app's host) and Google's callback
    (`GOOGLE_LOGIN_REDIRECT_URI`) are on different hosts. The state now records `app` explicitly.
  - **BUG-013:** as planned (company folders); `canAccessUpload()` also refuses clips and
    snapshots outright.
  - **BUG-014:** `GET /auth/me` also returns the phone, image, role and company.
  - **BUG-020:** a fixed one-minute refresh (and on focus) instead of scheduling the next boundary
    — simpler, and no clock maths in the browser.
  - **BUG-021:** "Checking your payment…" for a minute at most; "didn't go through" only for a
    checkout Xendit reports as failed.
  - **BUG-022:** no API test — the test app always runs the payment sandbox, so a venue without
    online payment can't be set up there.
  - **BUG-026 / 027** were done by two helper agents in parallel and reviewed; BUG-026 added
    `stats` to the Users and Roles lists and a `/admin/home` landing route.
  - BUG-017 wasn't reproduced in a browser (the headless probe didn't render); the fix refuses the
    input either way.
- 2026-11-30: QA round 2 on this branch (same four passes). Most fixes hold. Reopened six whose
  fixes had gaps or caused regressions — BUG-012 (removing an override can raise someone above the
  remover), BUG-014 (the profile merge brings back "must change password"), BUG-015 (a stale tab
  writes its old token back; sign-out racing a refresh), BUG-018 (sign-in fails when Google
  returns to a different address than it started on; new-tab / modifier clicks), BUG-023 (a 404
  after load shows "Reconnecting…" forever), BUG-027 (doubled "isn't available" text). New:
  BUG-028 – BUG-036, the worst BUG-028 (money's 2-decimal check refuses ₱19.99, ₱149.95 …,
  pre-existing). Added as Phase 7.
- 2026-11-30: Phase 7 built. The six reopened bugs are Fixed again; BUG-028 – BUG-036 Fixed.
  Choices: BUG-018 — no cookie, a clear "finish where you started" page and `PLAYER_APP_URL`
  documented as the exact address; BUG-032 — the return path may be 1000 characters (longer falls
  back) rather than moving the picks out of the URL; BUG-034 — default taken without an answer: a
  player staff removed may ask again (Pending), never straight back in (new `club_members.removedBy`,
  migration 057); BUG-030 adds data migration 056. BUG-035 / 036 were done by helper agents and
  reviewed.
- 2026-12-03 — closed in PLAN-011 housekeeping: shipped and in use; the manual checks left open below weren't recorded.
