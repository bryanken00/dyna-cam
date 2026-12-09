# CR-063 · Cancel an unpaid booking any time

> **Status:** In progress · **Requested:** 2026-12-09 · **Requested by:** bryanken00, DGSI · **Size:** S
> **Checklist:** [checklist.md](checklist.md) · **Plan:** — · **Related:** PLAN-003 (Phase H, player cancel and move), CR-046 (online payment only), PLAN-012 (TLPE)

## Requested change

On a booking's own page, a player whose booking **isn't paid yet** can cancel it themselves at any
time, even close to the start. Cancelling just frees the court; there is nothing to refund.

## Today

A player can cancel or move their own booking only until the venue's cut-off (for example 12 hours
before the start). After that, the page only says "To cancel or change this booking, call the
venue". This also applies to a booking that was never paid. A player who books an hour ahead and
then can't pay (for example the payment method isn't working) is stuck on "Checking your payment…"
with no way to let the court go. The court stays held until the payment window runs out.

## Why

The cut-off protects the venue from late cancellations of **paid** bookings, where money goes
back. An unpaid booking only holds the court, so letting the player release it early is better for
everyone: the court frees up sooner and the player isn't stuck waiting. Asked from a screenshot of
a TLPE booking stuck on "Checking your payment…" with no Cancel button.

## Scope

**In**

- Cancel shows on a booking's page while it is waiting for payment, before or after the cut-off.
- The cancel itself is allowed for such a booking after the cut-off.
- The help text under the buttons says why Cancel is there after the cut-off.
- The confirm box says that a payment that still comes through is refunded in full.

**Out**

- Move keeps the cut-off.
- A paid booking keeps the cut-off ("call the venue" after it).
- Staff cancelling in Admin is unchanged.

## Acceptance criteria

- A booking waiting for payment, starting in an hour: its page shows **Cancel**, and cancelling it
  frees the court.
- The same booking after it's paid (inside the cut-off): no Cancel, "call the venue" as before.
- If the player pays on the payment page after cancelling, the money is refunded automatically.
- Move still disappears after the cut-off.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Player app booking page (`web-app/`); the same page in `front/` |
| Data | None (no migration) |
| Build / rollout | API and web only; no app build, no recorder-box update |
| Permissions | None (the booking's own link) |
| Existing users | Players get Cancel on unpaid bookings later than before; nothing else changes |
| Size | S — one rule in three places in the API, help text on one page, tests |

A payment that lands after the cancel is already refunded in full (`decide()` →
`BOOKING_CANCELLED`); an order's shared checkout no longer matches what the order owes once one
booking is cancelled, so a payment through it is refunded whole (`AMOUNT_MISMATCH`) and the rest
of the order gets a fresh checkout from Pay again — both unchanged. The cancel's locked check
(`cancelBooking`) re-reads the booking, so a payment that confirms first brings the cut-off back.

## Open questions

- None.

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-09 | Asked directly ("Can we add cancel here?") |
