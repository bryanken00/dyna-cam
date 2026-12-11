---
type: fixed
impact: patch
audience: internal
ref: BUG-055
---

Payments recorded in Billeroo are no longer refused as being "in the future".

## Dev notes

- back/: `lib/payments/billeroo.js` sends `paymentDate` / `postingDate` in UTC (`billerooDate()`); Billeroo reads zone-less dates as UTC, so Manila times looked 8 hours ahead and got 422 "Must be a date in the past or in the present."
- back/: `utils/billerooPosts.js` posts with the real time as `postingDate`, not the job's clock.
- Billeroo posting (PLAN-012) hasn't shipped yet, so this is internal. After deploying, use Post again (Admin → Payments → Online payment) for any `Failed` Billeroo posts; `Queued` ones retry on their own.
