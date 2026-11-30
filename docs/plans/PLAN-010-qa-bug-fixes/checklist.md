# PLAN-010 · Fix the bugs from the 2026-11-30 QA and security review — Checklist

> Tick items as they land. Plan: [plan.md](plan.md). Each bug's own `fix.md` holds its detailed
> checklist; tick it too, set the bug to `Fixed` and add its changelog entry (`ref: BUG-NNN`).

## Phase 1 · Security (Critical)

### BUG-011 · Staff session after sign-out
- [x] `passport.jwt.config.js`: refuse a payload whose `type !== "access"`
- [x] `BasicLayout.jsx`: Logout calls `useLogoutAdmin` (server revokes the refresh token), then resets
- [x] Test: a refresh token sent as `Bearer` on `/admin/users` → 401; an access token still works

### BUG-012 · Self-granted permissions
- [x] `utils/permissionGuard.js`: own-account / own-role refusal and the "not above your own level" check (Owner exempt)
- [x] `user-permissions.controller.js` (single + bulk), `roles.controller.js` (update), `users.controller.js` (create / update role) use it; unknown `permissionId` → 400
- [x] Users page: no Manage permissions on your own row; levels above your own disabled
- [x] Tests: own account, own role, above-own level refused; granting at or below your level still works; Owner unaffected

### BUG-013 · Cross-company files
- [x] `upload.controller.js`: general images go to `uploads/admin/images/{companyId}/`
- [x] `canAccessUpload()`: own avatar / signature, own company's images; never `clips/` or `snapshots/`
- [x] Saving a flat-folder (old) image is allowed only if that path is already on the caller's company's record
- [x] Tests: another company's file → 404 on delete and refused on save; your own upload, replace and re-save still work

## Phase 2 · Data loss and broken features (High)

- [x] BUG-014: Account Settings loads `GET /auth/me`; `PUT /auth/me` keeps absent `phone` / `imageUrl`; the store merges the reply (role and company stay); test: a PUT without `phone` keeps it
- [x] BUG-015: `playerStore` adopts another tab's tokens (`storage` event); refresh re-reads storage and runs once across tabs (Web Locks, fallback); a refresh after sign-out is dropped
- [x] BUG-016: Preview length frozen when Preview is tapped; `PreviewPlayer` keeps it out of the effect dependencies; `<video>` stays mounted in the error state

## Phase 3 · Player sign-in (Medium)

- [x] BUG-017: both `SignedIn` pages use the API's path rule; checked in headless Chrome on both apps after the fix — `/evil.example` and `//evil.example` → Go back `/me/games`, `/book/abc?date=…` kept (the pre-fix redirect itself was never reproduced)
- [x] BUG-018: `/auth/google/start` sets the nonce cookie and puts its hash in `state`; `/callback` checks it (app flow exempt); tests for missing / wrong cookie and for the app flow

## Phase 4 · Booking and Open Play (Medium)

- [x] BUG-019: booking reply carries `order` (code, total, courts) when `orderId` is set; both booking pages show the order total and its courts; test for the reply
- [x] BUG-020: booking hooks refetch at `checkInFrom` / end / cut-off and on focus; Open Play session refetches at start and while Live
- [x] BUG-021: `failure_redirect_url` → `?checkout=failed`; both booking pages show not-paid + Pay again; query param dropped once read
- [x] BUG-022: `payable()` keeps player-hosted sessions; test

## Phase 5 · Resilience and Admin (Medium)

- [x] BUG-023: Session, Booking, Clip (front) and the player app's Booking page keep cached data on a failed refetch, with a "Reconnecting…" note
- [x] BUG-024: court / venue mutations invalidate bookings, booking settings and payment options; refund invalidates bookings; closures invalidate payments
- [x] BUG-025: permissions drawer clears `hasChanges` on open and on Discard

## Phase 6 · Minor issues (Low)

- [x] BUG-026: every line of its `fix.md` ticked (12 Admin items)
- [x] BUG-027: every line of its `fix.md` ticked (10 player-page items)

## Phase 7 · QA round 2

### Reopened (fix the gap, then back to Fixed)
- [x] BUG-012: removing an override is checked like a grant; Roles page and user Edit form gate your own access
- [x] BUG-014: merge only profile fields from `/auth/me` (never `mustChangePassword`); refresh it on password change; name max 50
- [x] BUG-015: a stale tab can't write its old token back; sign-out waits for a refresh in flight; refresh timeout
- [x] BUG-018: clear "finish on the same site" state with a restart button; `PLAYER_APP_URL` documented / set locally; modifier and new-tab clicks
- [x] BUG-023: a 404 after load shows not-found on both Booking pages
- [x] BUG-027: no doubled "Signing in isn't available" text

### New
- [x] BUG-028 (High): one tolerant 2-decimal money check in every validator and client mirror; tests
- [x] BUG-029: Save sends the previewed stretch
- [x] BUG-030: deleting a court retires its rates and future closures; data-only migration for courts already deleted; tests
- [x] BUG-031: venue form can't save while the address lists load (reproduce first)
- [x] BUG-032: over-long sign-in return path falls back instead of a raw 400; picks kept outside the URL
- [x] BUG-033: Profile uses the allow-list `safeNext`
- [x] BUG-034: product decision on rejoining after removal, then fix
- [x] BUG-035: every line of its `fix.md` (11 Admin items)
- [x] BUG-036: every line of its `fix.md` (7 player-page items)

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [ ] Tried by hand (needs a staff login, Google sign-in and a recording game — not available on the dev setup used here):
  - [ ] Staff: sign out, then the old session is refused; a manager can't raise their own or others' access; Account Settings save keeps the phone and doesn't bring back the password lock
  - [ ] Game page: Preview with Start moved and End on "now" plays; Save saves the previewed stretch
  - [ ] Booking: pay a 2-court order (total shown), cancel the checkout ("didn't go through"), check-in button appears on time
  - [ ] Player: sign in with Google; two tabs open past the 15-minute token life stay signed in; sign out in one signs out both
  - [ ] Venue form on a throttled connection keeps the barangay / city (BUG-031)
- [x] Every bug BUG-011 – BUG-027 set to `Fixed`, each with its changelog entry
- [x] [qa-security-review-2026-11-30.md](../../qa-security-review-2026-11-30.md) updated with what was fixed
- [ ] `plan.md` status set to `Done`
