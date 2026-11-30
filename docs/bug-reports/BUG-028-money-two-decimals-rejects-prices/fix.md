# BUG-028 · Prices like ₱19.99 or ₱149.95 are refused as "more than 2 decimals" — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] One shared helper in `validators/_helpers.js` (e.g. `pesos(max)`): `Math.abs(Math.round(v * 100) - v * 100) < 1e-6` (or a string regex), used by every money field
- [x] `web-app/src/utils/openPlay.js` and any front form that mirrors it: the same tolerant check
- [x] API test: 0.07, 1.10, 19.99, 149.95 accepted; 1.005 refused

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] grep for `Math.round(v * 100)` and `* 100 ===` across back/, front/, web-app/

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-028`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
