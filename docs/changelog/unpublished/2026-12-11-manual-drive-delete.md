---
type: added
impact: minor
audience: user
ref: CR-065
---

Staff can now clear a court's Google Drive whenever they want. In the court's Google Drive section, choose older than 24 hours, 2 days, 3 days or 7 days, then press Delete from Google Drive. The videos in that range go to the Drive's trash, and players see that the video was removed. Videos are still deleted automatically after the venue's keep time, as before.

## Dev notes

- back/: run `npm run db:migrate`. Migration `059_manual_drive_delete.sql` adds `driveDeleteRequestedAt` to `clips` and `session_videos`. It is a standalone-only file name, so it applies alongside `main`'s own 059.
- back/: adds `POST /api/v1/admin/courts/:courtId/google-drive/delete-old` with body `{ olderThanHours: 24 | 48 | 72 | 168 }` (`venues / courts` write). It only flags the videos; `jobs/driveCleanup.js` trashes them, and `nudgeDriveJobs()` starts a pass straight away. The court's `googleDrive.queue` now also returns `onDrive`, `deleting` and `olderThan`.
- back/: a game video whose Drive copy staff removed reports `driveState: "Removed"` on the player's page.
- front/: adds `DeleteFromDrive.jsx` in court setup, "Removed from Google Drive" in Sessions (no Send to Drive for it), and a removed message on the player's game page.
- Standalone edition only: don't cherry-pick to `main` without asking.
