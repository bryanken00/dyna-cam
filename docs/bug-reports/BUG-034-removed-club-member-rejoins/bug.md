# BUG-034 · A club member removed by staff can rejoin straight away

> **Status:** Fixed · **Severity:** Low · **Reported:** 2026-11-30 · **Reported by:** QA review round 2 (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

When staff take a player out of a club, the player can tap Join again and is back in at once (Open club) or waiting for approval (Approval club) — there's no way to keep someone out.

## Where

- **Page / screen / endpoint:** Admin → Clubs → members → Remove; player app → the club → Join · `POST /player/clubs/:key/join`
- **Account / role:** a removed player
- **Environment:** all

## Steps to reproduce

1. Staff remove a member from an Open club.
2. The player opens the club and taps Join.

## Expected

Needs a product decision: a player staff removed should not rejoin on their own (one who left on their own may).

## Actual

They're an Active member again.

## Root cause

Joining upserts with `ON DUPLICATE KEY UPDATE … status = IF(status = 'Removed', VALUES(status), status)`
([clubs.controller.js:55-86](../../../back/server/src/controllers/v1/player/clubs.controller.js#L55)), and staff removal sets that same
`Removed` (`admin/clubs.controller.js:154-173`) — leaving and being removed look alike. Found in the
round-2 security review; confirmed in code.

## Resolution

Default taken (no answer to the open question): new `club_members.removedBy` (`057_club_member_removed_by.sql`). Leaving sets `Player` and rejoins as before; staff removal sets `Staff`, and that player asking again becomes Pending in any club (staff decide); rejoining clears it. Test added to `back/tests/clubs.test.js`.
