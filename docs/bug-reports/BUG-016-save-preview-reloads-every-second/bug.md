# BUG-016 · Save preview reloads every second and never plays

> **Status:** Fixed · **Severity:** High · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

On a recording game's page, previewing a stretch whose end is on "now" restarts the preview player every second, so the player sees a spinner or flicker and the preview never plays.

## Where

- **Page / screen / endpoint:** front → game page (`/s/:shareToken`) → Save the last … → Preview
- **Account / role:** anyone with the game link (no login)
- **Environment:** all browsers

## Steps to reproduce

1. Open a Recording game's page.
2. In Save the last …, drag the Start handle back (leave End on "now"), or open it in the first 3 minutes of a game.
3. Tap Preview.

## Expected

The stretch plays once.

## Actual

The player is torn down and reloaded every second (spinner / flicker); it never plays.

## Root cause

[SaveStretch.jsx:125-140](../../../front/src/pages/Public/Session/components/SaveStretch.jsx#L125): `useNow` re-renders every
second; with End on "now", `to = played` grows, and when `from` is fixed (Start moved, or fewer
than 180 s played so it clamps to 0) `length = to - from` grows with it. `length` is passed as
`lengthSeconds` (`:287`), which is in the preview effect's dependencies
([PreviewPlayer.jsx:84](../../../front/src/pages/Public/Session/components/PreviewPlayer.jsx#L84) `[url, blocked, lengthSeconds]`),
so every second the effect destroys hls.js, clears `src`, calls `load()` and starts over.

Related: in the `error` state the `<video>` is unmounted, so "Preview again" / switching camera
re-runs the effect with `videoRef.current === null` and stays on the error (`PreviewPlayer.jsx:27,136`).

## Resolution

The preview length is frozen when Preview is tapped (`SaveStretch.jsx`), `PreviewPlayer` reads it from a ref instead of reloading on change, and the `<video>` stays mounted (hidden) in the error state so Preview again works. Not yet tried in the browser.
