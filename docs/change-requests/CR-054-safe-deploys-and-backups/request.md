# CR-054 · Safe deploys with rollback, and real backups

> **Status:** Requested · **Requested:** 2026-12-03 · **Requested by:** bryanken00, DGSI · **Size:** L
> **Checklist:** [checklist.md](checklist.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) · **Related:** [system review 2026-12-03](../../system-review-2026-12-03.md), [BUG-041](../../bug-reports/BUG-041-deploy-ships-stale-or-dev/bug.md) (the minimal deploy fixes), CR-052 (player photos in uploads), [cloud deployment runbook](../../cloud-deployment-runbook.md)

## Requested change

- A deploy that goes wrong can be undone with one command, back to the previous version.
- The database is backed up automatically before every migration and every night, kept off the
  server, encrypted, and we've proven we can restore it.
- Uploaded files (logos, camera previews and, since CR-052, players' own photos) are backed up too.
- The API refuses to start in development mode on a real server.
- The master encryption key can be replaced without losing the data it protects.
- Log files on servers and boxes rotate by themselves.

## Today

- `back/push.sh` copies files over the running folder with `scp`, can run migrations, and reloads
  pm2. There's no backup before migrating and no way back except redeploying an older commit by
  hand (and a migration can't be undone).
- Runbook §13 *recommends* a nightly `mysqldump`, but there's no script, schedule or restore test,
  and it says uploads hold only logos and previews.
- The pm2 file defaults to development mode (BUG-041 fixes the default; nothing stops a wrong
  start).
- One key, `DEVICE_SECRET_KEY`, encrypts camera passwords, Drive tokens and every company's Xendit
  keys. Stored values start with `v1:`, a format version, not a key version, so the key can't be
  rotated.
- `pm2-logrotate` is installed only if the person setting up a box or server follows the README.

## Why

The platform now holds paying companies' bookings, payments and Xendit keys. Losing the database or
being stuck on a broken deploy would stop every venue. A backup nobody has restored isn't a backup.

## Scope

**In**

- Release folders with a `current` symlink, an rsync upload, a pre-migration database dump, and a
  rollback command.
- A scheduled, encrypted, off-site backup of the database and `public/uploads`, with a restore drill
  in the runbook.
- A start-up guard against development mode on a real server.
- A key id on encrypted values so `DEVICE_SECRET_KEY` can be rotated, plus a re-encrypt script.
- Log rotation set by the install steps for the API and the boxes.

**Out**

- Moving to a managed database or object storage (a later decision; the open questions note it).
- CI and monitoring (CR-055).

## Acceptance criteria

- After a deploy, running the rollback command brings the previous version back within a minute.
- Every deploy with migrations leaves a dated database dump on the server before it migrates.
- Each night a database and uploads backup lands off the server, and the runbook shows the last
  successful restore test date.
- Starting the API on a server whose public address is https without production mode fails with a
  clear message.
- After rotating the encryption key and running the re-encrypt script, cameras, Drive connections
  and online payments all still work.
- Logs on the API server and on a new box rotate without anyone setting it up by hand.

## Impact

| Area | Detail |
| --- | --- |
| Screens | none |
| Data | no schema change; encrypted values gain a key id (`v2:<keyId>:…`), old `v1:` values still readable; a one-off re-encrypt script |
| Build / rollout | server folder layout changes once (`/srv/dgsports/releases/<commit>` + `current`); nginx/pm2 paths updated. Recorder box install script gains log rotation (new boxes; existing boxes by hand) |
| Permissions | none |
| Existing users | none |
| Size | L: deploy script rewrite, backup scripts and schedule, secretBox change with tests, runbook rewrite of §5, §12 and §13, a restore drill |

## Open questions

- [ ] Where do off-site backups go (S3-compatible bucket, Google Drive, another server), and how long are they kept?
- [ ] Who holds the backup encryption key and `DEVICE_SECRET_KEY` outside the server (password manager / secrets manager)?
- [ ] Should we move to a managed MySQL with point-in-time recovery instead of self-run dumps?
- [ ] Rollback after a migration: restore the pre-deploy dump (losing bookings made since), or require migrations to be backward compatible so code can roll back alone?

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Pending | — | — | — |
