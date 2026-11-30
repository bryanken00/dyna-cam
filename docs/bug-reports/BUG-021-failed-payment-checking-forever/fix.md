# BUG-021 · A cancelled or failed payment shows "Checking your payment…" until the hold runs out — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Xendit: send failures to `?checkout=failed`
- [ ] Booking pages: treat `failed` (and `done` after the first poll still unpaid) as "not paid" — show Pay again + deadline; drop the param from the URL once read

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] A real successful payment still shows Paid without a reload

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-021`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
