---
type: fixed
impact: patch
audience: user
ref: BUG-027
---

Smaller fixes on the player pages: a refused form now says what's wrong instead of
"Validation failed"; each tournament division has its own team name box; My games updates right
after a booking is cancelled, moved or paid; leaving a club or following a venue says when it
fails; Booking details stays in the app; the sign-in button explains when signing in isn't
available; and a game's page keeps updating while it waits to start.

## Dev notes

- web-app/: new `utils/apiError.js`; `useSignInAvailable()` reads `signInAvailable` from the
  cached `GET /public/venues` (any page with a sign-in button fetches it once per 5 minutes).
- front/: the live view falls back to muted when a browser refuses to start it with sound.
- BUG-027 (round 2): "Signing in isn't available" isn't said twice on the sign-in page (`hideWhenOff`).
