# CR-064 · Live countdown to pay a booking

> **Status:** Done · **Requested:** 2026-12-09 · **Requested by:** bryanken00, DGSI · **Size:** S
> **Checklist:** [checklist.md](checklist.md) · **Plan:** — · **Related:** PLAN-003 (online booking holds), CR-046 (online payment only), BUG-054

## Requested change

While a booking waits for payment, its page shows a live timer of how long the player has left to
pay ("9:41 left to pay"). When it reaches zero, the page shows that the court was released.

## Today

The page says "Pay ₱2 online by 2:42 PM, Wed Dec 9, or the court is released." There is no live
timer. The automatic release already exists:

- Each venue sets how long the player has to pay ("Online payment hold", 5–60 minutes, in the
  venue's booking settings; Dink House Cebu: 15).
- When it runs out, the booking turns Expired and the court is freed (every minute, and whenever
  the page loads).

## Why

Players don't see how much time they have left, so a hold runs out without them noticing. A
running timer makes the deadline obvious.

## Scope

**In**

- A countdown on the booking's page while it waits for payment and less than an hour is left
  (mm:ss), next to the pay-by time.
- At zero, the page reloads the booking, so it shows the court was released.
- UI only: the page counts down to the pay-by time it already has (read as Manila time, so a
  phone in another time zone counts right). A phone whose clock is wrong counts wrong.

**Out**

- The hold length: still the venue's "Online payment hold" setting (set it to 10 for 10 minutes).
- Staff pay links held for more than an hour: they keep the pay-by time without a timer.
- Open Play spots and tournament entries waiting for payment (could follow the same way).

## Acceptance criteria

- A new online booking's page shows a timer counting down from the venue's hold (e.g. 10:00).
- The timer keeps the right time after a reload, and on a phone set to another time zone (with its
  clock set right).
- At 0:00 the page shows "It wasn't paid in time, so the court was released" without a manual
  reload.
- Paying before it runs out confirms the booking as before, and the timer disappears.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Player app booking page (`web-app/`); the same page in `front/` |
| Data | None (no API change) |
| Build / rollout | Web only |
| Permissions | None |
| Existing users | Players see a timer; nothing else changes |
| Size | S — a countdown hook and the status card, in both copies of the page |

## Open questions

- None.

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-09 | Asked directly ("Where the timer?"); UI only, no API change |
