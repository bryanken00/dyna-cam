# BUG-048 · Player app: actions misbehave on slow networks

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI) — system review 2026-12-03
> **Fix checklist:** [fix.md](fix.md)

## Summary

On a slow phone connection, the player app misbehaves in four ways:

- Pay, Join, Register and check-in buttons become tappable again while the checkout or game
  page is still loading.
- A request can spin forever.
- One failed page download throws the player out to the home page.
- After a date change, the booking grid keeps showing the old day's hours.

Source: [system review 2026-12-03](../../system-review-2026-12-03.md) ·
plan [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md).

## Where

- **Page / screen / endpoint:**
  - player app → Open Play session (`/open-play/:playToken`)
  - tournament (`/events/:key`)
  - booking (`/booking/:manageToken`) check-in
  - Book (`/book/:bookingToken`)
  - every lazy route
- **Account / role:** signed-in player
- **Environment:** production on mobile data (throttle to "Slow 3G" in DevTools to reproduce)

## Steps to reproduce / Root cause

1. **Join / Pay / Register / check-in tappable again while the next page loads.**
   - `window.location.assign(checkoutUrl)` runs in `onSuccess`. `isPending` turns false straight
     away, so a second tap sends another join, pay or register. The server replies 409 ("already
     on a team"), and an error flashes as the page leaves.
   - Where:
     - [OpenPlaySession/hooks.jsx:172-198](../../../web-app/src/pages/Public/OpenPlaySession/hooks.jsx#L172-L198)
     - [Event/hooks.jsx:81-112](../../../web-app/src/pages/Public/Event/hooks.jsx#L81-L112)
     - check-in at [Booking/hooks.jsx:199-206](../../../web-app/src/pages/Public/Booking/hooks.jsx#L199-L206)
   - The Book and Booking pay flows already handle this with `isRedirecting` plus a `pageshow`
     reset ([Book/hooks.jsx:158-168](../../../web-app/src/pages/Public/Book/hooks.jsx#L158-L168),
     [Booking/hooks.jsx:71-79](../../../web-app/src/pages/Public/Booking/hooks.jsx#L71-L79)).
2. **No request timeout.** Neither `axiosInstance`
   ([axios.js:11-16](../../../web-app/src/services/api/axios.js#L11-L16)) nor `playerAxios`
   ([player.js:129](../../../web-app/src/services/api/public/player.js#L129)) sets `timeout`; only
   the refresh call has one (`player.js:96`, 15 s). On a dead link, booking or check-in spins
   with no message.
3. **A failed page download loses the deep link.**
   - Every route is `lazy()` ([routes/index.jsx:9-13](../../../web-app/src/routes/index.jsx#L9-L13)).
   - A failed chunk import reaches the only error boundary, whose sole button sends to `/`
     ([ErrorBoundary.jsx:21-24](../../../web-app/src/components/ErrorBoundary.jsx#L21-L24)).
   - A player who opened `/booking/:manageToken` from an email lands on the home page.
4. **Book page shows the previous date's hours while the new one loads.**
   - Availability uses `placeholderData: keepPreviousData`
     ([bookings.js:37-47](../../../web-app/src/services/requests/public/bookings.js#L37-L47)).
   - The hook returns `availabilityFetching`
     ([Book/hooks.jsx:188, 340](../../../web-app/src/pages/Public/Book/hooks.jsx#L188)), but the
     page never uses it.
   - Taps on the new date go against the old day's free and taken chips.

## Expected

Buttons stay busy until the page has left (and reset on Back). A request gives up after a set
time with "Couldn't reach DGSports". A failed download offers Try again on the same URL. The
grid is clearly loading, and not tappable, until the new date's hours arrive.

## Actual

As above.

## Resolution

Fixed 2026-12-03 on `fix/review-2026-12-03-flows` (all in `web-app/`):

1. `hooks/useLeavingPage.js` — `leaveTo(url)` sets `leaving` before `location.assign`, and a
   page restored from the browser's cache (`pageshow`, `persisted`) clears it. Open Play Join /
   Pay, tournament Register / Pay and Booking check-in use it; their `isJoining` / `isPaying` /
   `isRegistering` / `isCheckingIn` stay true until the page has left. Book and Booking's Pay keep
   their own `isRedirecting` (BUG-027).
2. Both axios instances give up after 25 s (`REQUEST_TIMEOUT_MS`); the photo upload allows
   2 minutes. A timeout has no response, which every page already words as "Couldn't reach
   DGSports".
3. `ErrorBoundary`: Try again reloads the same address (Go home is the second button); a failed
   page download reloads once by itself (not again for the same address within a minute, so it
   can't loop) and then says "Couldn't load this page". Every route has its own boundary around
   its `Suspense`, so moving to another page clears the error.
4. Book: after a date change, while the previous day's hours are still on screen
   (`isPlaceholderData` and fetching), the grid is dimmed, `inert`, marked busy and headed
   "Updating…", and a pick is ignored. The 60 s background refresh doesn't trigger it.

Checked with `npm run lint && npm run build`; not tried on a throttled phone.
