# BUG-015 · Two open tabs sign the player out everywhere — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] `playerStore.js`: listen for `storage` events and adopt the other tab's tokens (or re-read storage before refreshing)
- [x] `player.js`: one refresh at a time across tabs (Web Locks / BroadcastChannel); drop the result if the player signed out meanwhile
- [x] Consider a short grace window on the API for the just-rotated token (same family) instead of revoking everything

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] The same pattern in `front/` (staff and back-office stores): check and log separately if affected

## Reopened 2026-11-30 (QA round 2)

- [ ] `playerStore.js`: never write a stale refresh token — `setAccessToken` must not persist (`partialize` reads the stored value, or keep the access token outside the persisted store); on `pageshow` with `persisted`, rehydrate from storage
- [ ] Sign-out: run inside `acrossTabs`, after awaiting any refresh in flight, with `readStoredRefreshToken()`
- [ ] Give the refresh request a timeout (e.g. 15 s) so a hung request releases the lock
- [ ] Lint / tests / build pass again; `bug.md` back to `Fixed` with the Resolution updated

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-015`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
