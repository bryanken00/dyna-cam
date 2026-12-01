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

## Reopened 2026-11-30 (QA round 2)

- [x] Removing an override (DELETE, and every current override missing from a bulk list) counts as granting the target's role level for that permission: run `grantProblem` against `roleGrants(target.roleId)` for those permissions
- [x] Tests: a removal that would raise someone above the remover is refused; a removal at or below the remover's level still works; the Owner can remove anything
- [x] front/: Roles → Manage permissions hidden for the role you hold, levels above your own disabled in the Roles permissions drawer; the user Edit form doesn't offer changing your own role or roles above your own (round-2 Admin QA #6)
- [x] Lint / tests / build pass again; `bug.md` back to `Fixed` with the Resolution updated

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-012`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
