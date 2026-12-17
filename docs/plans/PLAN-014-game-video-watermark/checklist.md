# PLAN-014 · Watermark on game videos and saves — Checklist

> Tick items as they land. Plan: [plan.md](plan.md) · Request: [CR-065](../../change-requests/CR-065-video-watermark/request.md)

## Benchmark first (decides go / settings)

- [ ] On a real venue box (N100, QSV): encode a 1-hour 1080p game from the buffer with the logo overlay; record the time, CPU load, file size vs the copy and how it looks side by side
- [ ] Same with libx264 `veryfast`, for the no-hardware case
- [ ] Set `QUALITY.game` and decide one vs two encodes at a time; write the numbers into plan.md

## Backend

- [x] Migration `063_platform_settings_watermark.sql`: `platform_settings` + `session_videos.watermarked TINYINT(1) NULL`
- [x] `GET|PUT /api/v1/backoffice/settings/watermark` + `POST|DELETE …/watermark/logo` (super admin, Zod validator, PNG ≤ 1 MB ≥ 200 px, server-built path), logged with `platformAudit`
- [x] `/device/config` returns `watermark: { logoUrl (signed), corner, widthPercent, opacity } | null`
- [x] `drive-session` accepts optional `watermarked` and stores it; Admin session videos return it
- [x] Tests: setting read/write + audit row; non–super-admin refused; `/config` with watermark on / off / no logo; `drive-session` with and without `watermarked`

## Recorder box

- [x] `sync.js`: download the watermark logo (path change only), keep options; config cache keeps options, not the URL
- [x] `config.js`: `"watermark"` in `DEVICE_CAPABILITIES`; `WATERMARK_SOFTWARE` (default off)
- [x] `game.js`: `planGameOutput` (pure): copy / encode + reason
- [x] `game.js`: `buildGameEncodeArgs` (pure): overlay at corner / size / opacity, audio copy, `+faststart`, same `-t`
- [x] `clipper.js`: `QUALITY.game` (3000k / max 4000k for now; revisit with the benchmark)
- [x] `makeGameFile`: encode path, timeout by game length, one fallback to copy on failure → `watermarked: false`
- [x] `jobs.js` / `drive.js`: `watermarked` sent with `drive-session`
- [x] Heartbeat `system.watermark` (`on` / `off` / `no-logo` / `no-encoder`); log on start and change
- [x] Unit tests: `planGameOutput` cases, encode args per corner / encoder, fallback on encode failure, `watermarked` in drive-session
- [x] `npm run smoke`: a watermarked game file (h264, faststart, ≈ window, logo pixels present in the chosen corner) and the copy path unchanged
- [x] README: watermark section (what it costs, `WATERMARK_SOFTWARE`, heartbeat value)

## Frontend

- [x] Back office **Settings** page with the **Video watermark** card: upload, live preview over a sample court picture, corner, size, opacity, on/off, Save
- [x] Sidebar entry and route under `/backoffice/settings`
- [x] Admin → Sessions video list: "No watermark" badge when `watermarked = 0`

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd edge && npm run lint && npm test && npm run smoke` passes
- [x] Migration applied, or noted as pending for deploy
- [ ] Tried end to end: set the watermark in the back office → record a game on a test box → the file on Drive has the logo; turn it off → the next one doesn't
- [x] Changelog entry added in `docs/changelog/unpublished/` (`ref: PLAN-014` / `CR-065`)
- [ ] `plan.md` status set to `Done`
