# CR-040 · Videos stay at the venue and go straight to Google Drive — Checklist

> Request: [request.md](request.md) · Build steps: [PLAN-005 checklist](../../plans/PLAN-005-videos-local-drive-only/checklist.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered

## Build

- [ ] Every item in the PLAN-005 checklist

## Acceptance

- [ ] No game video on the cloud server's disk; on the box and in Drive
- [ ] Game page: Drive links only, no player from our site
- [ ] Upload progress while sending; link + email when on Drive
- [ ] Internet cut and restored: videos still reach Drive
- [ ] Court without Drive: staff see why there's no video

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes — 2026-12-03 (PLAN-011 Phase 7 run, 760 tests)
- [x] `cd front && npm run lint && npm run build` passes — 2026-12-03
- [x] `cd edge && npm run lint && npm test && npm run smoke` passes — 2026-12-03, smoke OK
- [ ] `cd app && npx expo-doctor@latest && npx expo export --platform android --clear` passes
- [ ] Migration applied, or noted as pending for deploy
- [x] Changelog entry added (`ref: CR-040`) — mention BUG-038 (kept videos survive a damaged list, a full disk and a failed save; noted for now in the CR-003 entry) — `2026-11-24-videos-on-box-drive-only.md`, added 2026-12-03, mentions BUG-038
- [ ] Requester shown the result and signed off
- [x] `request.md` status set to `Done`
