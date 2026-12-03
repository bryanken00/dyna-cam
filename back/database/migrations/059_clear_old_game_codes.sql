-- 059_clear_old_game_codes.sql
-- BUG-044: a game's 6-character code only ever gated a payment at the counter
-- (CR-015). Games have started free since CR-039, and 042 made every unpaid one
-- Free, but their codes stayed — and Find a game (now retired, 410) turned any
-- such code into the game's share link. Codes that gate nothing are cleared.
-- A game with a recorded payment keeps its code: it is the reference staff see
-- on that payment in Admin → Payments. Clip codes never resolved publicly.

UPDATE recording_sessions s
SET s.payCode = NULL, s.dateUpdated = UTC_TIMESTAMP() + INTERVAL 8 HOUR
WHERE s.payCode IS NOT NULL
  AND s.paymentStatus <> 'Unpaid'
  AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.sessionId = s.sessionId);
