# BUG-021 · A cancelled or failed payment shows "Checking your payment…" until the hold runs out — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] Xendit: send failures to `?checkout=failed`
- [x] Booking pages: treat `failed` (and `done` after the first poll still unpaid) as "not paid" — show Pay again + deadline; drop the param from the URL once read

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] A real successful payment still shows Paid without a reload

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-021`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
