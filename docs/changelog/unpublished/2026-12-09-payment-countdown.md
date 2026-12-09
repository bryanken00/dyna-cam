---
type: improved
impact: minor
audience: user
ref: CR-064
---

A booking waiting for payment now shows a live timer of how long is left to pay ("9:41 left to
pay"). When it runs out, the page shows the court was released, without a reload.

## Dev notes

- `web-app/`, `front/`: `hooks/usePayCountdown.js` counts down to the booking's `payBy` (read as
  Manila time) and reloads the booking at 0. The status card shows it when under an hour. No API
  change.
