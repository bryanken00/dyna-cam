---
type: fixed
impact: patch
audience: user
ref: BUG-036
---

More small fixes on the player pages: a failed payment on an Open Play or tournament page now
says it didn't go through; going back from the checkout shows the latest free times; My games
keeps your games on screen when the connection drops; and "today" and "x min ago" follow
Philippine time on any phone.

## Dev notes

- front/: player-app-only paths (`/open-play`, `/events`, `/clubs`, `/team-invite`, `/coaching`,
  `/me/settings`) redirect to the player app (`VITE_PLAYER_APP_URL`), or show a note when it isn't set.
- web-app/: `manilaNowDayjs()` in `utils/dynaCam.js`.
