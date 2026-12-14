# CR-057 · Booking on phones: summary in view, clear picks, unpaid holds you can't miss — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered

## Build

- [x] API: player game log returns `holdExpiresAt` (and the order's pay link or order code) for `Pending` bookings (`utils/players.js`); test — as `pay: { total, payBy, bookings, manageToken }` on each unpaid upcoming booking (the order's total, pay-by = its earliest hold)
- [x] API: `GET /player/bookings/open-hold` — the signed-in player's one open unpaid order at any venue (page link, total, pay-by time, venue name; no business IDs); test that another player's hold isn't returned
- [x] Book (`web-app/src/pages/Public/Book/index.jsx`): sticky phone bar `md:hidden`, at `bottom: calc(4rem + env(safe-area-inset-bottom))`, showing games count, total and Review (scrolls to or opens the details); hidden when nothing is picked — Review scrolls to the details; the bar hides once they're on screen (IntersectionObserver)
- [x] `PickChip.jsx`: picked = primary fill + check icon; keep `aria-pressed` — `strong` prop, used by the Book picker
- [x] Play (`MyGames/index.jsx` `BookingCard`): unpaid booking shows a "Pay ₱X by h:mm" button with a countdown; pays the **whole order** (reopens the order's one invoice) — `components/player/PayHoldButton.jsx`
- [x] Book (every venue): "You have an unpaid booking — pay ₱X by h:mm" banner with Pay, matching BUG-042's rule that a player can't book again until it's paid or expires — with See booking; refetched when Book gets 409 `UNPAID_BOOKING`
- [x] Tap targets ≥ 44 px: `NotificationBell.jsx:63` (`w-9 h-9`), `PlayerAccountMenu.jsx:44` (`size-8`), Book "Clear" button, `PlayerTabs.jsx` labels (11.5 px) — bell and picture `size-11`, Clear `min-h-11`, labels 12.5 px
- [x] Date strip (`BookingDatePicker.jsx`, Book and Move): week arrows moved up beside Calendar (44 px; Calendar icon-only on phones) so the seven days get the full width — at 360 px each day was ~25 px and "Today" spilled into "Wed"; days ≥ 38 px with no side padding ("Today" and "Closed" fit), the week scrolls sideways below ~340 px; the picked day is filled like a picked hour (no tick); Book's card padding 16 px on phones — added 2026-12-03 at the requester's ask

## Acceptance

- [x] Total and continue button in view after tapping an hour on a 360 px phone — 2026-12-03 in a 360 px phone browser: the bar shows "2 games · ₱1,800 · Review" above the tabs. Found and fixed: it hid as soon as the summary card's empty top peeked out under the grid; it now hides only once the total row is wholly above the tab bar
- [x] Picked hours readable in bright light (checked on a phone outdoors or at max brightness) — white on court blue with a tick, 8.3:1 contrast (measured in the browser; not taken outdoors)
- [x] Left checkout → Play shows Pay by h:mm with a countdown → checkout opens again — sandbox: Back from checkout → Play "Pay ₱1,800 by 11:37 AM", 14:54 → 14:52 left, "Pays all 2 games booked together" → Pay opened the same two-game ₱1,800 checkout → paid → "You're booked". Countdown recoloured (amber text was unreadable on white; now grey, red in the last 2 minutes)
- [x] Venue page banner shows until paid or released — shown while unpaid, gone after paying; a second booking meanwhile is refused with "Finish paying your other booking first". See booking moved to its own line (inside the sentence its 44 px target spread the lines apart)
- [x] Bell, picture, Clear and tabs easy to tap — measured: bell and picture 44×44, Clear 55×44, tabs 90×64 with 12.5 px labels
- [x] Date strip roomy on a 360 px phone — measured: days 39×78 with 37 px inside ("Today" 32 px, "Closed" 35 px), arrows and calendar 44×44; at 320 px it scrolls inside the card, the page doesn't. Also checked: the Calendar month popover (306 px, fine) and Open Play's day strip (58 px days, fine)

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes — 710 tests; `player-sign-in.test.js` › "lists the player's bookings" fails in the last minutes of an hour (books the current hour; fails the same without this change) — passes once the hour turns
- [x] `cd web-app && npm run lint && npm run build` passes
- [x] Changelog entry added (`ref: CR-057`) — added to `2026-11-26-pick-hours-multi-court.md` (CR-047, not yet released)
- [x] Requester shown the result and signed off — bryanken00, 2026-12-14
- [x] `request.md` status set to `Done`
