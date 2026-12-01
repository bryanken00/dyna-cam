-- 056_retire_deleted_court_rates_closures.sql
-- BUG-030: deleting a court left its own price rates and closures Active, which made the
-- venue's Booking settings (and closures) refuse to save. The court delete now retires
-- them; this retires those left behind by courts deleted before the fix. Data only.

UPDATE court_rates r
  JOIN courts c ON c.courtId = r.courtId AND c.status = 'Deleted'
SET r.status = 'Deleted', r.dateUpdated = c.dateUpdated
WHERE r.status != 'Deleted';

UPDATE court_closures cl
  JOIN courts c ON c.courtId = cl.courtId AND c.status = 'Deleted'
SET cl.status = 'Deleted', cl.dateUpdated = c.dateUpdated
WHERE cl.status != 'Deleted' AND cl.playSessionId IS NULL AND cl.tournamentId IS NULL;
