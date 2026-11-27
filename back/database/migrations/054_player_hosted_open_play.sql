-- 054_player_hosted_open_play.sql
-- PLAN-009: a player hosts Open Play on their own court booking.
--
-- play_sessions.hostPlayerId  the player hosting it (NULL: the venue's own session). A hosted
--                             session takes the booking's window and court; its fee, if any, is
--                             paid to the host at the court, outside the system (spots are Free).
-- play_session_bookings       the booking(s) a hosted session runs on — the booking holds the
--                             court, so the session writes no court block of its own. A booking
--                             hosts one session at a time (the unique key; a cancelled session's
--                             link is removed so the booking can host again).

ALTER TABLE play_sessions
  ADD COLUMN hostPlayerId VARCHAR(50) NULL AFTER clubId,
  ADD INDEX idx_play_sessions_host (hostPlayerId),
  ADD CONSTRAINT fk_play_sessions_host FOREIGN KEY (hostPlayerId) REFERENCES players(playerId);

CREATE TABLE IF NOT EXISTS play_session_bookings (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  playSessionId VARCHAR(50) NOT NULL,
  bookingId VARCHAR(50) NOT NULL,
  UNIQUE INDEX uq_play_session_bookings_booking (bookingId),
  INDEX idx_play_session_bookings_session (playSessionId),
  CONSTRAINT fk_play_session_bookings_session FOREIGN KEY (playSessionId) REFERENCES play_sessions(playSessionId),
  CONSTRAINT fk_play_session_bookings_booking FOREIGN KEY (bookingId) REFERENCES bookings(bookingId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
