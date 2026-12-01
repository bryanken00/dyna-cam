-- 058_player_own_photo.sql
-- CR-052: a player's picture is their own upload, never Google's. Sign-in stopped copying the
-- Google photo; this clears the Google links already saved. `photoUrl` now holds only an
-- uploaded file's stored path (/public/uploads/admin/player-photos/{playerId}/...), returned
-- as a signed link. NULL = no picture (the app shows the player's initial).

UPDATE players
SET photoUrl = NULL
WHERE photoUrl IS NOT NULL AND photoUrl NOT LIKE '/public/uploads/%';
