# BUG-055 · Billeroo refuses every post: "Must be a date in the past or in the present." — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced with the steps in bug.md (Billeroo test host, 2026-12-09)
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] `lib/payments/billeroo.js` `postTransaction()`: send `paymentDate` and `postingDate` in UTC
  (the callers keep passing Manila time; the client converts)
- [x] `tests/helpers/fakeBilleroo.js`: refuse a date in the future, read as UTC, with Billeroo's 422
  message, as the real one does
- [x] `utils/billerooPosts.js`: `postingDate` is the real time of the call, not the job's clock
  (a retry run with a later `now`, as in the tests, would otherwise send a future date)
- [x] `tests/tlpe-payments.test.js`: the posted dates are the payment's time in UTC

## Check nothing else broke

- [x] Searched for other dates sent to Billeroo or TLPE (`paymentDate`, `postingDate`,
  `time_offset`). TLPE's checkout carries its own `time_offset: "+08:00"`, so it is unaffected.
- [x] Billeroo retry and Post again still work (existing tests)

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes (lint: no new warnings; tests 792/795, the 3
  link-preview CR-058 failures are the same on main)
- [ ] The steps in bug.md no longer reproduce (for the user: restart the API, then Post again): Post again in Admin posts the 4 waiting / failed
  payments to the test host
- [x] Changelog entry added (`ref: BUG-055`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
