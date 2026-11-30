# BUG-015 · Two open tabs sign the player out everywhere

> **Status:** Fixed · **Severity:** High · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

With the player app open in two tabs, the second tab's token refresh makes the first tab present an already-used refresh token; the API treats that as theft and revokes every session of the player — all tabs and the mobile app.

## Where

- **Page / screen / endpoint:** player app (`web-app/`), any signed-in page · `POST /api/v1/player/session/refresh`
- **Account / role:** any signed-in player
- **Environment:** all browsers

## Steps to reproduce

1. Sign in to the player app in tab A.
2. Open any player-app link in tab B (a booking email, a notification, open in new tab). Tab B refreshes on load (RT1 → RT2).
3. Wait for tab A's access token to expire (15 min) and use tab A.

## Expected

Both tabs stay signed in.

## Actual

Tab A refreshes with RT1 (already rotated) → the API revokes all the player's tokens → both tabs (and the mobile app) are signed out.

## Root cause

[playerStore.js:24](../../../web-app/src/store/playerStore.js#L24) persists the refresh token in localStorage but each tab
keeps its own in-memory copy (zustand `persist` reads storage once; nothing listens for
`storage` events). [player.js:35-49](../../../web-app/src/services/api/public/player.js#L35) refreshes with that
stale copy. The API rotates the token on every refresh and treats reuse as theft, revoking every
token of the player ([players.js:192-200](../../../back/server/src/utils/players.js#L192)).

Also: a refresh already in flight when the player signs out still calls `setSession` afterwards
(`player.js:39-46`), which can sign them back in (likely, not reproduced).

## Reopened 2026-11-30 (QA round 2)

The fix covers tabs that receive each other's `storage` events, but two paths still sign the
player out everywhere (round-2 player-app QA #2 and #3):

1. **A tab writes its stale token back.** zustand `persist` saves `refreshToken` on *every* `set`
   — including `setAccessToken(null)` on TOKEN_EXPIRED
   ([player.js:129](../../../web-app/src/services/api/public/player.js#L129)), which runs outside the lock. A tab that
   missed the other tab's event (e.g. restored from the back cache after Google or Xendit, which
   gets no storage events) overwrites the current token with its old one; the next refresh reuses it
   and the API revokes every session.
2. **Sign-out racing a refresh.** Sign-out ([player.js:67](../../../web-app/src/services/requests/public/player.js#L67))
   posts logout without taking the lock or waiting for a refresh in flight; if the logout lands first,
   the refresh reuses a revoked token and every session (incl. the mobile app) is revoked.

Also: the refresh request has no timeout, and now holds the cross-tab lock — a hung request blocks
signed-in calls in every tab.

## Resolution

Round 2: only signing in, a refresh and signing out may write the refresh token to storage (a guarded `persist` storage in `playerStore.js`), so a stale tab can't write its old token back; a page restored from the back cache rehydrates from storage; sign-out waits for a refresh in flight and runs under the cross-tab lock with the stored token; the refresh request has a 15 s timeout. Not yet tried with two signed-in tabs.

Player tokens are shared across tabs (`storage` event), refreshes are serialised across tabs (Web Locks, with a re-read of storage as the fallback), and a refresh that finishes after sign-out is dropped and revoked (`web-app/src/store/playerStore.js`, `services/api/public/player.js`). Not yet tried with two signed-in tabs.
