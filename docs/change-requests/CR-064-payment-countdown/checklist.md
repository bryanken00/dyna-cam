# CR-064 · Live countdown to pay a booking — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered

## Build

- [x] `web-app/` booking page: `usePayCountdown(payBy)` (Manila time; ticks each second; at 0
  reloads the booking once). The status card shows "mm:ss left to pay" when under an hour
- [x] `front/` booking page: the same

## Acceptance

- [x] A new online booking's page counts down from the venue's hold
- [x] Right after a reload and in another time zone
- [x] At 0:00 the page shows the court was released, without a reload
- [x] Paying confirms as before and the timer goes away

## Wrap-up

- [x] `cd web-app && npm run lint && npm run build` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] Changelog entry added (`ref: CR-064`)
- [x] Requester shown the result and signed off
- [x] `request.md` status set to `Done`
