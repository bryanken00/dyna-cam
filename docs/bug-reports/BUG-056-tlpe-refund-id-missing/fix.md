# BUG-056 · TLPE refund ID is never saved — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced: UAT 2026-12-16, full and partial refunds on the TLPE test host returned `id: null`
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] `lib/payments/tlpe.js` `refund()`: read the refund's ID from `data.transaction_id` (TLPE's
      shape), keeping the old field names as fallbacks; ignore it if it only repeats the payment's
      own ID
- [x] `tests/helpers/fakeTlpe.js`: answer `/refund` the way TLPE does
      (`data: { transaction_id: <new ID>, status_code, status_description }`)
- [x] Tests: a full and a partial TLPE refund store TLPE's refund ID in `payments.providerRefundRef`
  (`tlpe-payments.test.js`); `refundIdOf()` unit test in `tlpe-client.test.js`

## Check nothing else broke

- [x] Searched for other places that read TLPE reply fields that TLPE doesn't send (`refund_id`,
      `reference`); other hits fixed or logged as their own bug — none: the other `refund_id` reads are
      Xendit's own webhook fields
- [x] Xendit refunds unchanged (`online-payment.test.js` refund tests pass)
- [x] A refused TLPE refund (`ER.20.xx`) still shows **Refund failed**, with no refund ID (new test)

## Wrap-up

- [x] `cd back && npm run lint` passes (0 errors; the 12 warnings are in files this fix doesn't touch)
- [x] `cd back && npm test` passes: 794 of 797; the 3 failures are CR-058's link-preview tests, which read
      the local `.env`'s `APP_NAME` ("DiGiSports Cam") and pass with `APP_NAME=DGSports` — unrelated to this fix
- [x] A refund on the TLPE test host returns TLPE's refund ID through `refund()` (2026-12-16: refund of
      261216014953DFT8650 → `id: 261216015026QYE6255`, OK.02.00)
- [x] Changelog entry added (`type: fixed`, `ref: BUG-056`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
