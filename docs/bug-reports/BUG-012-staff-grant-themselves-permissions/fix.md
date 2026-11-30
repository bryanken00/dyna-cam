# BUG-012 · Staff with Users or Roles write can give themselves every permission — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] User permissions (single + bulk): refuse the caller's own `accountId` (403/404)
- [x] User permissions and roles: refuse granting a module/level above the caller's own (Owner exempt); 400 on an unknown `permissionId`
- [x] Roles: refuse editing the role the caller holds; Users: refuse assigning a role whose permissions exceed the caller's
- [x] `front/`: hide Manage permissions on your own row; disable levels above your own
- [x] API tests for each refusal (own account, own role, above-own level)

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] The Owner can still manage everyone; a manager can still manage staff below them

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-012`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
