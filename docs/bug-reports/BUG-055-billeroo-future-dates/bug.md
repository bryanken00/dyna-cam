# BUG-055 · Billeroo refuses every post: "Must be a date in the past or in the present."

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-12-09 · **Reported by:** bryanken00
> **Fix checklist:** [fix.md](fix.md)

## Summary

No paid TLPE transaction reaches Billeroo. Billeroo refuses every post because its payment and
posting dates look 8 hours in the future: we send Philippine time, and Billeroo reads it as UTC.

## Where

- **Page / screen / endpoint:** Admin → Payments → Online payment (Billeroo line: "0 posted ·
  3 waiting · 1 failed") · `utils/billerooPosts.js` → `lib/payments/billeroo.js` →
  `POST https://test-fs-api.billeroo.com/transaction/post`
- **Account / role:** company Owner (Dink House Inc., TLPE test mode)
- **Environment:** local, Billeroo test host

## Steps to reproduce

1. A company connected to TLPE and Billeroo, with its SKU set.
2. A player pays a booking through TLPE (e.g. `booking-TUR3SV`, paid 13:48 Manila).
3. The minute job, or Admin's Post again, posts it to Billeroo.

## Expected

Billeroo answers 200 `OK.00.05` "Payment Posted"; Admin counts it as posted.

## Actual

Billeroo answers 422 with `payment.paymentDate` and `payment.postingDate`: "Must be a date in the past
or in the present." The post stays Queued or Failed with that error, twice.

## Root cause

Confirmed 2026-12-09 against Billeroo's test host.

- [billerooPosts.js:106](../../../back/server/src/utils/billerooPosts.js#L106) passes the stored
  `paymentDate` and `now` (`getCurrentTimestampLocal()`). Both are Manila time,
  `YYYY-MM-DD HH:mm:ss`, with no zone.
- [billeroo.js](../../../back/server/src/lib/payments/billeroo.js) sends them unchanged.
- Billeroo reads a zone-less date as UTC: its own timestamps are `+0000`.

The same post for `booking-TUR3SV`:

| Dates sent | Billeroo's answer |
| --- | --- |
| Manila: `13:48:50`, at 06:52 UTC | 422 on both dates |
| UTC: `05:48:50` | No date error; only the then-missing `sku` was refused |

The fake Billeroo in the tests never checked dates, so the tests didn't catch it.

Found alongside (settings, not code): `BILLEROO_API_URL` pointed at the live host with a test token
(401), and the company had no SKU. Both are now set: the test host, and SKU `DigiSports`.

## Resolution

The Billeroo client (`lib/payments/billeroo.js`, `billerooDate()`) now converts `paymentDate` and
`postingDate` from Manila time to UTC before posting, and `postingDate` is the real time of the call
rather than the job's clock. The test Billeroo now refuses a future date, read as UTC, as the real
one does. Posts already queued retry on their own; a `Failed` one needs Post again in Admin →
Payments → Online payment.
