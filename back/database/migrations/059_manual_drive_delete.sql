-- 059_manual_drive_delete.sql
-- CR-065 (standalone): staff move a court's older Drive copies to the Drive's
-- trash by hand (Admin → court setup → Google Drive → Delete from Google Drive,
-- older than 24 hours / 2 / 3 / 7 days).
--
--  • driveDeleteRequestedAt: when staff asked for this copy to go. A copy with
--    it set is due for jobs/driveCleanup.js like an expired one, whatever its
--    keep time — same retries, same wait while the court needs reconnecting.
--
-- Standalone-only file name: main has its own 059, and the runner tracks files
-- by name, so both apply.

ALTER TABLE clips
  ADD COLUMN driveDeleteRequestedAt DATETIME NULL AFTER driveDeletedAt;

ALTER TABLE session_videos
  ADD COLUMN driveDeleteRequestedAt DATETIME NULL AFTER driveDeletedAt;
