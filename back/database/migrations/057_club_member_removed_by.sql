-- 057_club_member_removed_by.sql
-- BUG-034: leaving a club and being taken out by staff both left a member `Removed`, so a
-- player staff removed could rejoin at once. `removedBy` tells them apart: a player who left
-- rejoins as before; one staff removed is sent to the club for approval (Pending) when they
-- ask again. NULL = not removed (or removed before this — treated like leaving).

ALTER TABLE club_members
  ADD COLUMN removedBy ENUM('Player','Staff') NULL AFTER status;
