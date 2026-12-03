# BUG-039 · A live link can download a court's older footage

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI)
> **Fix checklist:** [fix.md](fix.md)
> **Source:** [system review 2026-12-03](../../system-review-2026-12-03.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md)

## Summary

A signed **live** link (15 minutes, given to the session device and, while a game records, to
anyone holding the game page link — CR-025) is meant to show what the court's camera sees now. It
can also fetch any older segment still in the court's buffer folder. That includes footage kept for
an earlier group's game (keep windows hold up to a whole game). Segment names are epoch seconds, so
they are easy to guess.

## Where

- **Page / screen / endpoint:** recorder box LAN live view: `GET /live/:courtId/<epoch>.ts?exp=…&sig=…` (and `cam2/`)
- **Account / role:** anyone with a game page link or a paired session device
- **Environment:** venue LAN
- **Recorder box (edge only):** all boxes with the LAN live view (CR-025/CR-029)

## Steps to reproduce

1. Record a game on court A, end it (its segments are kept until the whole-game file is made).
2. Start a new game on court A and open its game page to get a live link.
3. Change the segment name in a live segment URL to an epoch second from the first game, keeping
   the same `exp` and `sig`.

## Expected

A live link only serves segments in the current live window (the playlist's DVR span). Anything
older is a 404.

## Actual

The segment is served (200) as long as its file is still in the court's folder.

## Root cause

- [live.js:126-128](../../../edge/src/live.js#L126-L128): a live link's signature covers only
  `${courtId}.${exp}`, not a time range.
- [live.js:700-710](../../../edge/src/live.js#L700-L710): only replay requests are limited by
  `segmentInReplay`; a live segment request with a valid signature goes straight to `serveSegment`.
- [live.js:657-662](../../../edge/src/live.js#L657-L662): `serveSegment` opens whatever file of that name
  exists in the court's folder.

## Resolution

A live link now serves only segments the live playlist lists, or ones at most 30 s older than its oldest (`segmentInLiveWindow` in `edge/src/live.js`); anything older is a 404. Replay links still serve their own signed stretch.
