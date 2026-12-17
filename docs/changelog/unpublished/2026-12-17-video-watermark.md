---
type: added
impact: minor
audience: user
ref: CR-065
---

Game videos and saves can now carry the DGSports logo. A super admin uploads it once on the
back office's new Settings page, picks the corner, size and opacity, and turns it on. From then on
every venue's new videos reach Google Drive with the logo on them. A venue whose recorder box
can't add the logo still gets its videos, without it, and Admin → Sessions marks those videos
"No watermark".

## Dev notes

- back/: run `npm run db:migrate` — migration `063_platform_settings_watermark.sql` (new
  `platform_settings` table, `session_videos.watermarked`). Additive; the previous release ignores both.
- back/: `GET|PUT /api/v1/backoffice/settings/watermark`, `POST|DELETE …/watermark/logo` (PNG,
  ≤ 1 MB, ≥ 200 px wide, stored in `public/uploads/admin/platform/watermark/`), audited as
  `WATERMARK_UPDATE` / `WATERMARK_LOGO_UPLOAD` / `WATERMARK_LOGO_REMOVE`. `/device/config` adds
  `watermark`; `drive-session` takes optional `watermarked`; heartbeat `system.watermark`.
- edge/: **update the recorder box at every venue** for the watermark. Old boxes keep working
  against the new API, and keep sending videos without it. Encoding needs the hardware encoder
  (Intel QSV / VAAPI drivers, `ENCODER=auto`); optional `.env` `WATERMARK_SOFTWARE=true` uses the CPU.
- edge/: with the watermark on, a game video is encoded instead of copied, so it reaches Drive
  later. That's 4 s per minute of game on a Mac's VideoToolbox; it still has to be measured on an N100
  venue box (PLAN-014 benchmark) before turning it on everywhere.
- front/: back office **Settings** page (`/backoffice/settings`), "No watermark" in Admin → Sessions.
