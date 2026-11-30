# BUG-027 · Player pages: minor issues found in QA

> **Status:** Fixed · **Severity:** Low · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

Low-severity issues on the player app (`web-app/`) and the main app's public pages (`front/src/pages/Public/**`) from the 2026-11-30 QA, grouped so each can be ticked off on its own.

## Where

- **Page / screen / endpoint:** `web-app/src/**`, `front/src/pages/Public/**`
- **Environment:** all

## Steps to reproduce / Root cause

Each item names the page, what's wrong, and the code behind it.

1. **Server validation errors read "Validation failed".** web-app `errorText` reads only `response.data.message`; Zod reasons are in `errors[]` (`back/server/src/utils/catchAsync.js:18-26`). Host forms don't check fee (≤ 10000, 2 decimals) or the 64-player cap (`HostOpenPlay/hooks.jsx`, `OpenPlaySession/hooks.jsx`)
2. **Tournament page: one team-name input for every division; "Team Team Ana".** `Event/hooks.jsx` shares `teamName`; `Event/index.jsx:30` prefixes "Team" to a default name that has it; `utils/tournaments.js` `teamLine` tells a partner "Waiting for your partner" when it's the captain's payment
3. **My games stale after cancel / move.** `web-app/src/services/requests/public/bookings.js` doesn't invalidate `["player","games"]` / `["player","hostable"]`
4. **Leave club / Follow fail silently; Leave and Withdraw can double-submit.** `Club/hooks.jsx` handleLeave and `Venues/hooks.jsx` handleFollow have no `onError`; not disabled while pending
5. **My games "Booking details" leaves the app.** `MyGames/index.jsx` uses the API's absolute `bookingUrl` (PLAYER_APP_URL / APP_URL), a full reload, possibly another origin where the sign-in isn't stored — use a router link to `/booking/:token`
6. **Sign in offered when Google sign-in is off.** Only `/book` and `/book/:token` respect `signInAvailable`; Open Play, Events, Clubs, team invite, Play, Profile, Settings still show the button → "Signing in isn't available"
7. **A Waiting game's page never updates when recording starts.** `front/src/services/requests/public/sessions.js:14,28` — `LIVE` lacks `Waiting` (older / API-created games)
8. **Pay / Book buttons stay spinning after Back from checkout.** `Booking/hooks.jsx:49,198`, `Book/hooks.jsx:157,330` set `isRedirecting` and never reset it; restore on `pageshow` (bfcache, iOS Safari) — likely
9. **Live view blames the Wi-Fi when the page is https and the box http.** `front/.../Session/components/LivePanel.jsx:325` — say it's the certificate, like PreviewPlayer
10. **Live view may stay on a spinner after a link renewal with sound on.** `LivePanel.jsx` `useHlsPlayer` re-attaches unmuted and calls `play()` outside a tap (iOS blocks it) — speculative

## Expected

Each item behaves as described in its fix line in [fix.md](fix.md).

## Actual

As listed above.

## Reopened 2026-11-30 (QA round 2)

Item 6 (**regression**): where a prompt's own text already says sign-in is off, the button's
replacement repeats it — `/signed-in?error=off` reads "Signing in isn't available right now" twice
([index.jsx:104](../../../web-app/src/pages/Public/SignedIn/index.jsx#L104)); the same doubling appears on the sign-in
prompts on Play / Profile, Event and Open Play. (Round-2 player-app QA #7.)

## Resolution

Round 2: the web-app Google button takes `hideWhenOff`; the sign-in page uses it, so "Signing in isn't available" isn't said twice.

All 10 items fixed. Notable: the player app shows the validator's field message instead of "Validation failed" (`web-app/src/utils/apiError.js`) and checks the host forms' fee and 64-player cap; each tournament division has its own team-name input; cancel / move / pay / check-in refresh My games; Leave club, Follow and Withdraw report failures and can't double-submit; My games' Booking details stays in the app; the Google button says "Signing in isn't available right now" when sign-in is off; a Waiting game's page keeps refreshing; the venue booking pages reset after Back from checkout; the live view names the certificate problem and falls back to muted when a browser refuses sound. Items 8 and 10 weren't tried on a device.
