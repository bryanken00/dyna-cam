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

### Revision 2026-12-22 — two logos

- [x] back: `watermark2*` settings (`utils/watermark.js` `second`, `watermarkSlots`); `/device/config` `watermark.logos` (top-level fields = the first logo, for older boxes)
- [x] back: `POST|DELETE /admin/watermark/logo/:slot` (1 or 2; `/logo` = 1), PUT `corner2` / `widthPercent2` / `opacity2`, 409 `WATERMARK_SAME_CORNER`; a removed logo turns it off only when none is left; a new logo on the other's corner moves to a free one
- [x] back: tests (two logos to the box, same corner refused, remove one / the last)
- [x] edge: up to two overlays in one encode (`usableLogos`, `buildGameEncodeArgs` `logos`), each logo downloaded and cached (`logo.png`, `logo-2.png`)
- [x] edge: unit tests + smoke step (both bottom corners carry the logo)
- [x] front: Admin → Watermark with a card per logo (upload / replace / remove, corner, size, opacity), both in the preview

## Acceptance

- [ ] Admin → Watermark shows the DiGiSports Cam logo on the court preview
- [ ] Corner / size / opacity change the preview and Save keeps them
- [ ] Replace logo (PNG ≥ 200 px, ≤ 1 MB) and Remove logo (turns it off)
- [ ] The page shows whether the recorder box adds the watermark
- [x] A game's video has the logo in the chosen corner (smoke run)
- [x] Off → games are copied exactly as before
- [ ] Two logos: both in the preview, each in its corner; same corner refused; removing one keeps the other
- [x] Two logos on a game's video, left and right (smoke run)

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd edge && npm run lint && npm test && npm run smoke` passes
- [x] Migration applied, or noted as pending for deploy (pending: `npm run db:setup` on each install)
- [x] Changelog entry added (`ref: CR-066`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
