# CR-057 · Booking on phones: summary in view, clear picks, unpaid holds you can't miss — Checklist

> Request: [request.md](request.md)

## Before starting

- [ ] Approved (see request.md → Approval)
- [ ] Open questions answered

## Build

- [ ] API: player game log returns `holdExpiresAt` (and the order's pay link or order code) for `Pending` bookings (`utils/players.js`); test
- [ ] API: the signed-in player's open hold at a venue (endpoint per the open question); test that another player's hold isn't returned
- [ ] Book (`web-app/src/pages/Public/Book/index.jsx`): sticky phone bar `md:hidden`, at `bottom: calc(4rem + env(safe-area-inset-bottom))`, showing games count, total and Review (scrolls to or opens the details); hidden when nothing is picked
- [ ] `PickChip.jsx`: picked = primary fill + check icon; keep `aria-pressed`
- [ ] Play (`MyGames/index.jsx` `BookingCard`): unpaid booking shows a "Pay ₱X by h:mm" button with a countdown; goes to the booking's page / checkout
- [ ] Book: unpaid-hold banner with Pay
- [ ] Tap targets ≥ 44 px: `NotificationBell.jsx:63` (`w-9 h-9`), `PlayerAccountMenu.jsx:44` (`size-8`), Book "Clear" button, `PlayerTabs.jsx` labels (11.5 px)

## Acceptance

- [ ] Total and continue button in view after tapping an hour on a 360 px phone
- [ ] Picked hours readable in bright light (checked on a phone outdoors or at max brightness)
- [ ] Left checkout → Play shows Pay by h:mm with a countdown → checkout opens again
- [ ] Venue page banner shows until paid or released
- [ ] Bell, picture, Clear and tabs easy to tap

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] Changelog entry added (`ref: CR-057`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
