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

## Resolution

Player tokens are shared across tabs (`storage` event), refreshes are serialised across tabs (Web Locks, with a re-read of storage as the fallback), and a refresh that finishes after sign-out is dropped and revoked (`web-app/src/store/playerStore.js`, `services/api/public/player.js`). Not yet tried with two signed-in tabs.
