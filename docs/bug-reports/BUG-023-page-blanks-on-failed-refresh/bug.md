# BUG-023 · The game page goes blank when one background refresh fails

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

On the game page (and the booking and clip pages), one failed background poll — a few seconds of bad venue Wi-Fi — replaces the whole page with "Couldn't load this session", tearing down the live view and losing the picked stretch and any open preview.

## Where

- **Page / screen / endpoint:** front → `/s/:shareToken` (polls every 10 s while recording); also `/booking/:manageToken`, the clip page
- **Account / role:** anyone with the link
- **Environment:** phones on venue Wi-Fi

## Steps to reproduce

1. Open a Recording game's page, start the live view, pick a stretch.
2. Drop the connection for ~5 s (DevTools → Offline), then restore it.

## Expected

The page stays as it was (data kept) and quietly retries.

## Actual

The page switches to "Couldn't load this session"; on the next good poll it comes back with the live view restarted and the stretch lost.

## Root cause

[index.jsx:619](../../../front/src/pages/Public/Session/index.jsx#L619) checks `if (loadError || !session)` before
using the cached data React Query keeps after a failed refetch. Same pattern:
`front/src/pages/Public/Booking/index.jsx:126`, `front/src/pages/Public/Clip/index.jsx:175`.
Board and Stream already do it right (`loadError && !setup`).

## Reopened 2026-11-30 (QA round 2)

**Regression from the fix** on both apps' Booking page
([hooks.jsx:218-222](../../../front/src/pages/Public/Booking/hooks.jsx#L218), same in `web-app/`): `notFound` now
needs `!booking`, so a booking deleted while its page is open never shows "not found" — the old
booking stays on screen under a spinning "Reconnecting…" that never clears, still polling the 404.
For statuses that aren't polled, a failed focus refresh leaves the spinner until the next focus.
(Round-2 QA, both apps.)

## Resolution

Round 2: both Booking pages show not-found on a 404/400 even with an old copy on screen; "Reconnecting…" only for other errors.

Session and Clip (front) and both apps' Booking pages show the error state only when nothing has loaded; with data on screen a failed refresh shows a small "Reconnecting…" note.
