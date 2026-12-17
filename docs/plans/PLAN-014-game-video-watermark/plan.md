# PLAN-014 · Watermark on game videos and saves

> **Status:** In progress · **Created:** 2026-12-17 · **Owner:** bryanken00 · **Checklist:** [checklist.md](checklist.md)
> **Related:** [CR-065](../../change-requests/CR-065-video-watermark/request.md) (the ask), CR-006, CR-013, CR-040

## Goal

Every new whole-game video and save that the recorder box sends to a court's Google Drive carries
the DGSports watermark, which a super admin sets once in the back office. If a box can't add it,
the video still goes out, without the watermark.

## Context

- Game jobs (whole game and CR-013 saves alike) are made by
  [`makeGameFile`](../../../edge/src/game.js) with
  [`buildGameCopyArgs`](../../../edge/src/game.js): concat demuxer → `-c:v copy -c:a copy` → mp4.
  No filter, no logo, no encode, so it costs almost no CPU, and the file is the camera's own picture.
- A watermark needs the video **re-encoded**: you can't draw on a stream copy. The box already
  encodes for the retired clips and for STACKED restreams:
  [`encoderSettings`](../../../edge/src/clipper.js) (QSV / VAAPI / VideoToolbox / libx264),
  `detectEncoder` (`ENCODER=auto` test-encodes), and an image overlay in
  [`buildClipArgs`](../../../edge/src/clipper.js) (`logoLayout`: 12% of the width,
  bottom-right; no `drawtext`, which some builds lack).
- The clip watermark is the venue's logo: `venues.logoUrl` → `/config` `venue.logoUrl`
  ([device.controller.js](../../../back/server/src/controllers/v1/device/device.controller.js)) →
  [`sync.js`](../../../edge/src/sync.js) `updateLogo` downloads it into `DATA_DIR/logo/`.
- There's no platform-wide setting today: no table, no back-office page. The back office has
  Companies, Admins, Activity, Account
  ([front/src/pages/backoffice](../../../front/src/pages/backoffice)).
- Venue boxes are Intel N100-class with Quick Sync (edge README → Hardware). Games are one job at a
  time per box (`limits.game = 1`).

## Approach

### 1. API and data (back/)

- **Migration 063** `platform_settings`: `settingKey VARCHAR(60) PK`, `value TEXT NULL`,
  `updatedAt`, `updatedBy` (platform admin id). Rows: `watermarkEnabled` (`0/1`),
  `watermarkLogoUrl` (upload path), `watermarkCorner` (`BR|BL|TR|TL`, default `BR`),
  `watermarkWidthPercent` (6–20, default 12), `watermarkOpacity` (30–100, default 85).
  The same migration adds `session_videos.watermarked TINYINT(1) NULL` (NULL = made before this change / unknown).
- **Back office** `GET|PUT /api/v1/backoffice/settings/watermark` (super admin token, Zod
  validator, `optionalUploadPath()` + `canAccessUpload()` for the logo, PNG only, ≤ 1 MB, and at least
  200 px wide so it stays sharp), with each change written via `utils/platformAudit.js`. The upload uses the
  existing upload pipeline; check that `canAccessUpload` accepts a platform admin's own upload.
- **`/device/config`** adds `watermark: { logoUrl, corner, widthPercent, opacity } | null`
  (null when off or no logo; `logoUrl` signed and relative like `venue.logoUrl`). Read once per
  request, so a cached copy is fine.
- **`drive-session`** accepts an optional `watermarked: boolean` and stores it on the video
  (an old box doesn't send it → NULL). Admin's session videos return it.

### 2. Recorder box (edge/)

- `sync.js`: download `watermark.logoUrl` like the venue logo (into `logo/watermark.png`,
  re-download only when the path changes). Keep the options, and cache them (not the URL) with the config.
- `config.js`: add `"watermark"` to `DEVICE_CAPABILITIES` (for the heartbeat, so support can see
  which boxes have it).
- `game.js`: `planGameOutput({ watermark, logoPath, encoder })` (pure) decides `copy` or
  `encode`. It picks `encode` only when the watermark is on, the logo is downloaded and the box has a
  **hardware** encoder (or `WATERMARK_SOFTWARE=1` in `.env` allows libx264). Otherwise it picks `copy`, with a reason.
- `buildGameEncodeArgs` (new, pure): the same concat input and `-t` as the copy, plus
  `-i logo -filter_complex "[1:v]scale=<w>:-2,format=rgba,colorchannelmixer=aa=<opacity>[l];[0:v:0][l]overlay=<corner>,<enc.tail>[v]"`
  → `-map [v] -map 0:a? -c:a copy -bsf:a aac_adtstoasc`, the video encoded with
  `encoderSettings(encoder, { quality: "game" })`, `+faststart`. The picture keeps the camera's size (no
  scaling). `QUALITY.game` is set from the benchmark, around the camera's own rate (≈ 3–4 Mbit/s
  max at 1080p), so files stay about today's size. Gaps work the same (the concat list is unchanged),
  and so do `durationSeconds` and `gaps`.
- `makeGameFile`: encode when the plan says so. A **failed encode falls back to the copy once**
  (logged as a warning, `watermarked: false`); a hardware failure doesn't switch to libx264 for a whole game.
  Encode timeout: scaled to the game's length (e.g. 2× the duration + 10 min), not `COPY_TIMEOUT_MS`.
- `jobs.js`: no new phase. `copying` covers the encode, and a restart mid-encode already goes back to
  `waiting` and makes the file again. Pass `watermarked` into `sendToDrive` → `drive-session`.
- Heartbeat `system.watermark`: `on` | `off` | `no-logo` | `no-encoder` (optional for the API; shown
  in the box's log at start and when it changes).

### 3. Back office UI (front/)

- A **Settings** page (`/backoffice/settings`), in the back-office sidebar, with a **Video
  watermark** card: logo upload (via `getImageUrl()`), a preview of the logo laid over a 16:9 sample
  court picture at the chosen corner / size / opacity, the on/off switch, and Save. React Query +
  the services layer, per `frontend-conventions`.

### 4. Admin

- Admin → Sessions, a game's videos: a "No watermark" badge when `watermarked = 0`
  (nothing shown for NULL / older videos).

### Alternatives considered

- **Watermark while recording** (encode the ring buffer): it breaks the box's first rule (the buffer is
  never re-encoded) and costs an encoder per camera, 24/7. No.
- **The camera's own on-screen text** (Tapo "OSD"): free, but text only (no logo), set by hand per
  camera in the Tapo app, and it also shows on the live view and streams. Still a useful stop-gap
  until this ships: a venue can set the camera's OSD text to "DGSports".
- **Add the logo on the API server**: CR-040 keeps videos off the API (the box sends straight to
  Drive). No.
- **Show the logo only in the player app**: the file on Drive (the thing that gets shared) would have
  none. No.
- **libx264 everywhere**: on an N100 it's an estimated 2–3× real time with all cores busy, which
  competes with stacked restreams. Only allowed with `WATERMARK_SOFTWARE=1`.

## Affected areas

| Area | Files / tables | Change |
| --- | --- | --- |
| Database | `back/database/migrations/063_platform_settings_watermark.sql` | `platform_settings`; `session_videos.watermarked` |
| API | `controllers/v1/backoffice/settings.controller.js` (new), `validators/`, `controllers/v1/device/device.controller.js`, `controllers/v1/device/game-videos.controller.js` (drive-session), the Admin session-videos reply | setting CRUD, `/config` `watermark`, `watermarked` stored and returned |
| Recorder box | `edge/src/sync.js`, `config.js`, `game.js`, `clipper.js` (`QUALITY.game`), `jobs.js`, `drive.js`, `health.js`, README | logo download, decide, encode with overlay, fallback, heartbeat |
| UI | `front/src/pages/backoffice/Settings/` (new), back-office sidebar and routes, Admin Sessions video list | settings page, "No watermark" badge |
| Permissions | back office (super admins) | none new; changes audited |

## Out of scope

- Watermarks on live streams (Facebook/YouTube restreams) and on the LAN live view.
- Per-company or per-venue logos (white-label).
- Re-processing videos made before this change.
- Moving text (date, court, score).

## Risks

- **Videos reach Drive later, and a busy evening backs up.** The box does one game at a time. With 4
  courts × 2 cameras × 1-hour games ending together, that's 8 encodes in a row. At ~10 min each, the
  last video would be ~80 min late. Mitigation: **benchmark first** on a real box (1-hour 1080p game, QSV) and
  decide. Options if it's too slow: run 2 game encodes at once on QSV; watermark saves only; or hardware
  decode as well (`-hwaccel qsv` + `overlay_qsv`).
- **Quality loss or bigger files from re-encoding.** Mitigation: `QUALITY.game` tuned in the benchmark,
  compared side by side with a copy; check size per hour.
- **A broken encoder on one box.** `detectEncoder` test-encodes at start; a failed encode falls back to
  the copy, so the player still gets the video, and the heartbeat shows `no-encoder`.
- **Disk:** the encode writes one output file, as the copy does. There's no extra temporary file.
- **A restart mid-encode** redoes the whole encode (longer than redoing a copy). This is acceptable. The
  phase handling already avoids redoing it every second (BUG-038).
- **A logo that's hard to see on a court** (dark logo on dark wall). Mitigation: the back-office preview,
  and a white version of the logo with opacity.

## Open questions

- [ ] The CR-065 open questions (logo, live streams, white-label, no-encoder fallback, extra wait, logo file)
- [ ] After the benchmark: one encode at a time, or two on QSV boxes?

## Revisions

- 2026-12-17: Created.
- 2026-12-17: Approved with the recommendations (DGSports logo only; no live streams; no white-label;
  no hardware encoder → send without). Built. Changes from the draft: the logo has its own upload
  endpoint (`POST|DELETE /backoffice/settings/watermark/logo`, path built on the server, so no
  `canAccessUpload` check is needed), and `writeGameFile` takes `runFfmpeg` / `probeVideo` from
  ctx so the fallback is unit-tested. Smoke on a Mac (VideoToolbox): a 60 s game watermarked in
  4.2 s, about 14× real time, 3.2 MB vs 2.8 MB copied. The N100 benchmark is still to do.
