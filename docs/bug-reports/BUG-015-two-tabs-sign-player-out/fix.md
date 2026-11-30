# BUG-015 · Two open tabs sign the player out everywhere — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] `playerStore.js`: listen for `storage` events and adopt the other tab's tokens (or re-read storage before refreshing)
- [ ] `player.js`: one refresh at a time across tabs (Web Locks / BroadcastChannel); drop the result if the player signed out meanwhile
- [ ] Consider a short grace window on the API for the just-rotated token (same family) instead of revoking everything

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] The same pattern in `front/` (staff and back-office stores): check and log separately if affected

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-015`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
