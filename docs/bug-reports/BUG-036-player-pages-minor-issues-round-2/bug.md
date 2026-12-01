# BUG-036 · Player pages: minor issues found in QA round 2

> **Status:** Fixed · **Severity:** Low · **Reported:** 2026-11-30 · **Reported by:** QA review round 2 (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

Low-severity issues on the player app and the main app's public pages from the second QA round (2026-11-30), grouped so each can be ticked off on its own.

## Where

- **Page / screen / endpoint:** `web-app/src/**`, `front/src/pages/Public/**`
- **Environment:** all

## Steps to reproduce / Root cause

Each item names what's wrong and the code behind it.

1. **Booking page: "Already paid? It shows here within a minute." under "The payment didn't go through"; long court names push the time out of the order list at 360 px.** both `Booking/index.jsx` (BUG-021 / BUG-019 copy and layout)
2. **`?checkout=failed` ignored on Open Play and tournament pages.** Xendit's failure redirect now reaches `/open-play/:t` and `/events/:k`; they handle only `done` — show "didn't go through" and drop the parameter
3. **Book page after Back from checkout shows stale availability.** the held slot looks free; refetch availability on `pageshow` (persisted)
4. **Game page keeps polling its link after it starts returning 404.** `front/src/services/requests/public/sessions.js:25-33` — stop on 404
5. **The main app's player pages miss fixes made in the player app.** front MyGames blanks on a failed refresh (BUG-023 pattern) and links Booking details absolutely (BUG-027 #5); front `/signed-in?error=off` still offers the Google button
6. **Player-page links land on the main app's home when `PLAYER_APP_URL` is empty.** `front/src/routes/index.jsx` has no `/open-play`, `/events`, `/clubs`, `/team-invite`, `/me/settings`; forward them to the player app or require `PLAYER_APP_URL`
7. **Times use the phone's clock, not Manila.** web-app: Booking check-in "today" (`Booking/index.jsx:328`), My games next-up (`MyGames/hooks.jsx:27`), `NotificationBell.jsx:14`

## Expected

Each item behaves as its fix line in [fix.md](fix.md) describes.

## Actual

As listed above.

## Resolution

All 7 items fixed (by a helper agent, reviewed). Both Booking pages drop "Already paid?…" after a failed payment and show the order's courts on two lines (name, then time); Open Play and tournament pages say a failed checkout didn't go through and drop the parameter; the Book pages refetch availability when restored from the back cache; the game page stops polling a 404; the main app's My games keeps its data on a failed refresh (the player app's too) and links Booking details in-app, and its sign-in page hides the button when sign-in is off; player-app-only paths on the main app go to the player app, or show "Open this in the DGSports player app" (`pages/Public/PlayerAppOnly`); the player app's "today / x min ago" use Manila time (`manilaNowDayjs()`).
