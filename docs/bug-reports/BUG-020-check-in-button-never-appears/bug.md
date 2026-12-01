# BUG-020 · Check-in button never appears on a booking or session page left open

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

A Confirmed booking's page opened before check-in time keeps saying "Come back … from 6:45 PM" and never shows "I'm at the court — start recording" until the player reloads; an Open Play session page opened early never turns Live, so the queue never shows.

## Where

- **Page / screen / endpoint:** player app and front → `/booking/:manageToken`; player app → `/open-play/:playToken`
- **Account / role:** a player with a Confirmed booking / a joined session
- **Environment:** all browsers (phones keep tabs open)

## Steps to reproduce

1. Open a Confirmed booking's link more than 15 min before its start.
2. Leave the page open past `checkInFrom`.

## Expected

The check-in button appears by itself at check-in time.

## Actual

Nothing changes until a manual reload.

## Root cause

[bookings.js:54-58](../../../web-app/src/services/requests/public/bookings.js#L54) (and the same hook in
`front/src/services/requests/public/bookings.js`): `refetchInterval` returns `false` for any
status but `Pending`, and both apps set `refetchOnWindowFocus: false` globally
(`config/queryClient.js:9`). `useGetOpenPlaySession` (`web-app/src/services/requests/public/openPlay.js:52-59`)
has no interval at all, so `useGetMyPlayQueue` (enabled only when `state === "Live"`) never starts.

## Resolution

Both apps' booking hooks refetch a Confirmed, not-ended booking every minute and on window focus; the player app's Open Play session refetches every minute before its start and every 30 s while Live.
