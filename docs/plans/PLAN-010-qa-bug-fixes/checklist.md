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
- [ ] BUG-015: `playerStore` adopts another tab's tokens (`storage` event); refresh re-reads storage and runs once across tabs (Web Locks, fallback); a refresh after sign-out is dropped; tried with two tabs past the 15-minute expiry
- [ ] BUG-016: Preview length frozen when Preview is tapped; `PreviewPlayer` keeps it out of the effect dependencies; `<video>` stays mounted in the error state; tried with Start moved and End on "now"

## Phase 3 · Player sign-in (Medium)

- [ ] BUG-017: tried `/signed-in?error=failed&next=/%5Cevil.com` in a browser (confirm the hypothesis); both `SignedIn` pages use the API's path rule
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

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [ ] Tried in the browser at 390 px and 1440 px: staff sign-out and permissions, account settings save, game page Save preview, booking pay / check-in, player sign-in with two tabs
- [x] Every bug BUG-011 – BUG-027 set to `Fixed`, each with its changelog entry
- [x] [qa-security-review-2026-11-30.md](../../qa-security-review-2026-11-30.md) updated with what was fixed
- [ ] `plan.md` status set to `Done`
