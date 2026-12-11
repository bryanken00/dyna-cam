# CR-065 · Delete from Google Drive by hand (standalone)

> **Status:** In progress · **Requested:** 2026-12-11 · **Requested by:** bryanken00 · **Size:** S
> **Checklist:** [checklist.md](checklist.md) · **Plan:** — · **Related:** CR-001 (court Google Drive), CR-017 / CR-026 (automatic Drive cleanup), CR-040 (videos go from the box to Drive), CR-053 (standalone edition)

## Requested change

In a court's **Google Drive** section, staff get a **Delete from Google Drive** button with a
range to choose: **older than 24 hours, 2 days, 3 days or 7 days**. Every video from that court
that has been on the Drive at least that long is moved to the Drive's trash. "24 hours" means
every video that has been on the Drive for 24 hours or more.

> "it has auto and manual. just add this manual"

## Today

Drive copies leave only on their own: a game's video goes when the venue's keep time is over
(7 days by default), older replays after 2 days. Staff can't free the Drive sooner — they have to
open Google Drive and delete files there themselves, which DiGiSports Cam doesn't know about.

## Why

The court's Google account fills up (about 35 GB per camera per week). Staff want to clear
older games from the Drive when they choose, without waiting for the keep time.

## Scope

**In**

- The court's Google Drive section (Venues → court setup) — a range picker, how many videos each
  range would remove, and the button, with a confirm step.
- The videos are moved to the Drive's trash by the same background work as the automatic
  cleanup (retries, waits while the court needs reconnecting), and their game folders go once
  they're empty.
- The player's game page and Sessions say the video was removed from Google Drive.

**Out**

- The automatic cleanup is unchanged.
- No "everything" option and no venue-wide button: one court at a time, at least 24 hours old.
- A removed video can't be sent to Drive again.
- `main` — this is for the standalone edition.

## Acceptance criteria

- On a connected court, the Google Drive section shows how many videos are on the Drive and a
  range picker: older than 24 hours, 2 days, 3 days, 7 days, each with how many videos it covers.
- Choosing a range and confirming moves those videos to the Drive's trash within a minute or so;
  newer videos stay.
- While it works, the section says how many are still being deleted.
- The player's game page no longer offers Open in Google Drive for those videos and says the
  video was removed from Google Drive.
- In Sessions, the video shows "Removed from Google Drive".
- Staff with read-only access to courts don't see the button.
- The automatic cleanup still deletes after the venue's keep time, as before.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Admin → Venues → court setup → Google Drive; Admin → Sessions → game detail; player game page |
| Data | New column `driveDeleteRequestedAt` on `clips` and `session_videos` (migration `059_manual_drive_delete.sql`, standalone-only name so it can sit next to `main`'s 059) |
| Build / rollout | API + website only; no recorder box or app change |
| Permissions | Existing `venues / courts` write (same as Connect / Disconnect) |
| Existing users | Nothing changes unless staff press the button |
| Size | S — one endpoint, a flag the existing cleanup job reads, one control in the Drive section |

## Open questions

- [x] Where does the button go? → the court's Google Drive section (each court has its own Drive).
- [x] Which ranges? → 24 hours, 2 days, 3 days, 7 days, measured from when the video reached Drive.

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-11 | asked directly |
