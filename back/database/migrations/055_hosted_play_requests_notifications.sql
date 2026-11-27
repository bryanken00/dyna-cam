-- 055_hosted_play_requests_notifications.sql
-- PLAN-009: joining a player-hosted Open Play session is a request the host confirms; players
-- get in-app notifications.
--
-- play_signups.status   + Requested  asked to join a player-hosted session; the host hasn't
--                                    answered (it doesn't take a place until confirmed)
--                       + Declined   the host said no
-- player_notifications  what a player is told in the app (a bell in the player app): kind, a
--                       title and a line, and the player-app path it opens. readAt NULL = unread.

ALTER TABLE play_signups
  MODIFY COLUMN status ENUM('Pending','Requested','Confirmed','CheckedIn','Cancelled','Declined','Expired','Deleted')
    NOT NULL DEFAULT 'Pending';

CREATE TABLE IF NOT EXISTS player_notifications (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  notificationId VARCHAR(50) NOT NULL UNIQUE,
  playerId VARCHAR(50) NOT NULL,
  kind VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  body VARCHAR(500) NULL,
  link VARCHAR(500) NULL,
  readAt DATETIME NULL,
  status ENUM('Active','Deleted') NOT NULL DEFAULT 'Active',
  dateCreated DATETIME NOT NULL,
  dateUpdated DATETIME NOT NULL,
  INDEX idx_player_notifications_player (playerId, status, readAt),
  INDEX idx_player_notifications_created (playerId, dateCreated),
  CONSTRAINT fk_player_notifications_player FOREIGN KEY (playerId) REFERENCES players(playerId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
