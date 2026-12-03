---
type: improved
impact: major
audience: user
ref: CR-040
---

Game videos and saves no longer go through DGSports' servers. Each venue's recorder box keeps a
game's videos and sends them straight to the court's Google Drive. Players get their game as a
Google Drive link on the game page, in the Drive-link email and on the courtside device; the
website no longer plays or downloads videos itself. A court needs Google Drive connected for
players to get their videos. Until it's connected, the box keeps them for the venue's keep time.

## Dev notes

- back/: `POST /device/game-videos/:id/drive-session` opens each Drive upload (`session_videos.delivery = 'Drive'`), then `progress`, `drive-done` (the file is read back from Drive before it's believed) and `box-deleted`. The old `/start`, `/chunk`, `/finish` answer 410 `BOX_UPDATE_REQUIRED`, and game jobs go only to a box that reports `drive-direct`. The API never stores or serves a video file. PLAN-005 / CR-040.
- edge/: BUG-038 — kept videos survive a damaged list, a full disk and a failed save (also noted in the CR-003 entry).
- edge/: `drive.js` (`sendToDrive`) and `videos.js` (`VideoStore`, `DATA_DIR/videos/`). **Every venue box needs this update** before the API is deployed, or its games won't be handed out.
- Entry added 2026-12-03 in PLAN-011 housekeeping: the change was merged on 2026-11-24 without one.
