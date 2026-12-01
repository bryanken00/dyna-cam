---
type: fixed
impact: patch
audience: user
ref: BUG-035
---

More small Admin fixes: a very long search no longer replaces the page with an error; new or
changed courts and venues show up straight away in Open Play, Tournaments and Clubs; refunds
show in Payments and on the Open Play or tournament page at once; long bookings can be moved
with a price check; "Pair a device" is offered for a game waiting to start; and Logout can't be
clicked twice.

## Dev notes

- back/: the move-booking quote accepts up to 1440 minutes; a single video's Send to Drive answers
  409 when the court's Google Drive isn't connected (same check as the whole game's).
- front/: `SearchInput` has `maxLength` (default 100).
