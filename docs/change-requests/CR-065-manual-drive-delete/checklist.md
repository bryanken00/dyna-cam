# CR-065 · Delete from Google Drive by hand (standalone) — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered

## Build

- [x] Migration `059_manual_drive_delete.sql`: `driveDeleteRequestedAt DATETIME NULL` on `clips` and `session_videos`
- [x] `utils/driveKeep.js`: the ranges (24, 48, 72, 168 hours)
- [x] `jobs/driveCleanup.js`: a copy with `driveDeleteRequestedAt` set is due
- [x] `utils/courtDrive.js`: `requestDriveDelete()`; `driveQueue()` adds what's on Drive by age and how many are being deleted
- [x] `jobs/driveJobs.js`: `nudgeDriveJobs()` starts a pass right away
- [x] `POST /admin/courts/:courtId/google-drive/delete-old` (`venues / courts` write, validated range, 404 other company / deleted court, 409 not connected)
- [x] `utils/sessionVideos.js`: a Ready video whose Drive copy was removed is `Removed`, not `NotShared`
- [x] Front: service + mutation, range picker and button in `GoogleDriveSection.jsx`
- [x] Front: player page and Sessions say "Removed from Google Drive"
- [x] Tests in `tests/google-drive.test.js`

## Acceptance

- [ ] Connected court shows on-Drive count and the range picker with counts
- [ ] Confirming trashes the chosen range; newer videos stay (covered by API tests; to check in the app)
- [ ] "N being deleted" shows while it works
- [ ] Player page says the video was removed from Google Drive
- [ ] Sessions shows "Removed from Google Drive"
- [ ] Read-only staff don't see the button (API refuses them — tested)
- [x] Automatic cleanup unchanged (existing cleanup tests pass)

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] Migration applied, or noted as pending for deploy (applied to the local dev database; `npm run db:migrate` on deploy)
- [x] Changelog entry added (`ref: CR-065`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
