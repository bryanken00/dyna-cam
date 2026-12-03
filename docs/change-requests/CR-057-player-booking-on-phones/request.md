# CR-057 · Booking on phones: summary in view, clear picks, unpaid holds you can't miss

> **Status:** In progress (built and tried at 360 px 2026-12-03 on `cr/review-2026-12-03-player`; sign-off left) · **Requested:** 2026-12-03 · **Requested by:** bryanken00, DGSI · **Size:** M
> **Checklist:** [checklist.md](checklist.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) · **Related:** CR-047 (pick slots on any courts), CR-046 (pay online to reserve), [system review 2026-12-03](../../system-review-2026-12-03.md)

## Requested change

Make booking a court easy on a phone:

- While picking hours, always show what's picked and the total, with one tap to go on.
- Make picked hours clearly look picked, even outdoors.
- If a player leaves checkout without paying, show them, on Play and on the venue's page, that
  those hours are theirs, unpaid, until a set time, with a Pay button.
- Make the small buttons big enough to tap.

## Today

- On a phone the booking page is one long column. The summary and the "Book …, pay ₱X now"
  button only appear after the whole grid of hours, which can be several screens of scrolling.
- A picked hour differs from a free one only by a slightly darker thin border.
- A player who backs out of checkout sees their held hours as "Taken" on the booking page.
- On Play, the booking shows only a small "Waiting for payment" dot and a "Booking details" link:
  no Pay button and no pay-by time.
- The notification bell, the account picture, "Clear" and the bottom tab labels are smaller than
  the 44 px tap size the app's own rules ask for.

## Why

Picking hours is the app's core action, and most players book on a phone at or on the way to
the court. Players who don't see the total don't book, and held hours left unpaid block the court
for other players until the hold runs out.

## Scope

**In**

- A sticky bar on phones above the tab bar: "N games · ₱total · Review", which brings the
  details and Book button into view.
- A filled look plus a check mark for picked hours.
- On Play: a "Pay ₱X by h:mm" button with a countdown on unpaid bookings.
- On a venue's booking page: a banner "You have unpaid hours here — pay by h:mm", with a Pay
  button, when the signed-in player has an unpaid hold at that venue.
- 44 px tap targets for the bell, the account picture, Clear and the tab bar.

**Out**

- A new checkout or payment method.
- Changing how long holds last.

## Acceptance criteria

- On a phone, after tapping an hour, the total and a button to continue are on screen without
  scrolling.
- A picked hour is easy to tell from a free one in bright light.
- After leaving checkout without paying, Play shows "Pay ₱X by h:mm" with a countdown, and
  tapping it opens checkout again.
- Opening that venue's booking page shows the unpaid-hours banner until it's paid or released.
- The bell, picture, Clear and tabs can be tapped easily with a thumb.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Player app: Book (`/book/:bookingToken`), Play (`/me/games`), header (bell, account), tab bar |
| Data | No migration. The API's player game log must also return `holdExpiresAt` for `Pending` bookings (`back/server/src/utils/players.js` `BOOKING_SELECT`, ~line 301). The Book page needs the signed-in player's open hold at that venue: a small player endpoint, or the game log filtered by venue. |
| Build / rollout | None (web app and API deploy) |
| Permissions | None |
| Existing users | Same flow, clearer layout; not breaking |
| Size | M: UI work on Book and Play, plus one small API addition with a test |

## Open questions

- [x] Book page banner? **New `GET /player/bookings/open-hold`** returning the player's one open unpaid order (its own page link, total, pay-by time; no business IDs). With BUG-042's rule — all must be paid before booking again — there is at most one, at any venue, so the banner shows on every venue's Book page (default taken 2026-12-03).
- [x] Pay button? **Pays the whole order** — reopens the order's one invoice (owner, 2026-12-03).

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-03 | Approved with PLAN-011 |

## Revisions

- 2026-12-03 — tried in a 360 px phone browser with the payment sandbox; fixed the Review bar hiding too early, the banner's See booking spacing and the countdown's colour.
- 2026-12-03 — requester: the date strip is cramped on a phone. Added: arrows beside Calendar, roomier days, the picked day filled.
