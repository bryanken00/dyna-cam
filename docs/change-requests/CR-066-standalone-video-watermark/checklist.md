# CR-066 · Video watermark, set in Admin (standalone) — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)

## Build

- [x] back: migration 063 (same file as `main`), `utils/watermark.js` (same as `main`)
- [x] back: `/device/config` `watermark`, heartbeat `system.watermark`, drive-session `watermarked`, `toAdminVideo` `watermarked`
- [x] back: `/api/v1/admin/watermark` (GET, PUT, POST/DELETE `/logo`) under `venues.list`, audited; GET adds the boxes' watermark state
- [x] back: setup seeds the trimmed `watermark.png` as the logo (on) when none is set
- [x] back: tests (settings, logo upload/remove, `/device/config`, drive-session, permissions)
- [x] edge: main's watermark encode (`planGameOutput`, `buildGameEncodeArgs`, `writeGameFile`), logo download/cache, `watermark` capability, `WATERMARK_SOFTWARE`
- [x] edge: unit tests + smoke step
- [x] front: Admin → Watermark page (sidebar, route), services, "No watermark" in Sessions
- [x] docs: edge README, edge-conventions skill, CLAUDE.md standalone note

## Acceptance

- [ ] Admin → Watermark shows the DiGiSports Cam logo on the court preview
- [ ] Corner / size / opacity change the preview and Save keeps them
- [ ] Replace logo (PNG ≥ 200 px, ≤ 1 MB) and Remove logo (turns it off)
- [ ] The page shows whether the recorder box adds the watermark
- [x] A game's video has the logo in the chosen corner (smoke run)
- [x] Off → games are copied exactly as before

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd edge && npm run lint && npm test && npm run smoke` passes
- [x] Migration applied, or noted as pending for deploy (pending: `npm run db:setup` on each install)
- [x] Changelog entry added (`ref: CR-066`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
