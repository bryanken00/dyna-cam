---
type: added
impact: minor
audience: user
ref: CR-066
---

New game videos and saves now carry the DiGiSports Cam logo in a corner before they go to Google
Drive. In Admin → Watermark staff can replace or remove the logo, add a second one (for example
the venue's own logo on the other side), pick each logo's corner, size and opacity, turn the
watermark on or off, and see whether the venue's recorder box adds it.

## Dev notes

- back/: migration `063_platform_settings_watermark.sql` (the same file as main's CR-065) — run
  `npm run db:setup`; on a new database, or one without a watermark setting yet, it also copies
  the DiGiSports Cam logo (`scripts/assets/watermark-logo.png`) into
  `public/uploads/admin/platform/watermark/` and turns the watermark on (only once).
- back/: `GET|PUT /api/v1/admin/watermark`, `POST|DELETE /api/v1/admin/watermark/logo[/:slot]`
  (slot 1 or 2; Venues read / write, audited as `watermark`); `/device/config` `watermark`
  (with `logos: [...]`, up to two); drive-session `watermarked`; heartbeat `system.watermark`.
- edge/: the recorder box needs updating to add the watermark (an older box keeps copying the
  game). It encodes only with a hardware encoder (Intel Quick Sync / VAAPI / VideoToolbox); a box
  with only `libx264` sends videos without it unless `WATERMARK_SOFTWARE=true` in
  `edge/.env.standalone` (slow: about as long as the game).
- front/: Admin → Watermark page; "No watermark" on a video in Sessions.
