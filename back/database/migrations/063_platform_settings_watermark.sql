-- 063_platform_settings_watermark.sql
-- CR-065 / PLAN-014: DGSports' own watermark on every game video and save.
--
-- platform_settings            one row per DGSports-wide setting, changed only in the back
--                              office (super admins). CR-065 uses these keys:
--                                watermarkEnabled       '1' / '0'
--                                watermarkLogoUrl       stored upload path of the PNG
--                                watermarkCorner        BR | BL | TR | TL
--                                watermarkWidthPercent  6–20 (% of the video width)
--                                watermarkOpacity       30–100 (%)
--                              A missing row means the default (utils/watermark.js).
-- session_videos.watermarked   1 = the box burned the watermark in, 0 = it sent the video
--                              without (off, no logo, no encoder, encode failed), NULL = made
--                              before CR-065 or by a box that doesn't report it.
--
-- Additive: the previous release ignores both.

CREATE TABLE IF NOT EXISTS platform_settings (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  settingKey VARCHAR(60) NOT NULL UNIQUE,
  value TEXT NULL,
  updatedBy VARCHAR(50) NULL,
  dateCreated DATETIME NOT NULL,
  dateUpdated DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE session_videos
  ADD COLUMN watermarked TINYINT(1) NULL AFTER durationSeconds;
