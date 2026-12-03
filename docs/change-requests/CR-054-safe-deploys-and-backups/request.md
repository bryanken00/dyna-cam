# CR-054 · Safe deploys with rollback

> **Status:** In progress (built 2026-12-03; server checks and sign-off left) · **Requested:** 2026-12-03 · **Requested by:** bryanken00, DGSI · **Size:** M
> **Checklist:** [checklist.md](checklist.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) · **Related:** [system review 2026-12-03](../../system-review-2026-12-03.md), [BUG-041](../../bug-reports/BUG-041-deploy-ships-stale-or-dev/bug.md) (the minimal deploy fixes), [cloud deployment runbook](../../cloud-deployment-runbook.md)

## Requested change

- A deploy that goes wrong can be undone with one command, back to the previous version.
- The API refuses to start in development mode on a real server.
- The master encryption key can be replaced without losing the data it protects, and a copy of it
  lives outside the server.
- Log files on servers and boxes rotate by themselves.

**Decided 2026-12-03: no database backups.** The owner chose not to back up the database — no
nightly off-site backup and no copy before migrations. Game videos stay where they are today: on
the recorder box and in each court's Google Drive (CR-040).

## Today

- `back/push.sh` copies files over the running folder with `scp`, can run migrations, and reloads
  pm2. There's no way back except redeploying an older commit by hand.
- The pm2 file defaults to development mode (BUG-041 fixes the default; nothing stops a wrong
  start).
- One key, `DEVICE_SECRET_KEY`, encrypts camera passwords, Drive tokens and every company's Xendit
  keys. Stored values start with `v1:`, a format version, not a key version, so the key can't be
  rotated.
- `pm2-logrotate` is installed only if the person setting up a box or server follows the README.

## Why

A broken deploy stops every venue. With no database backup, a deploy must never need the database
put back: code has to roll back on its own.

## Scope

**In**

- Release folders with a `current` symlink, an rsync upload, and a rollback command.
- A rule that every migration is **backward compatible** (adds, never drops or renames in the same
  release), so the previous code still runs on the migrated database.
- A start-up guard against development mode on a real server.
- A key id on encrypted values so `DEVICE_SECRET_KEY` can be rotated, plus a re-encrypt script;
  `DEVICE_SECRET_KEY` kept in DGSI's password manager.
- Log rotation set by the install steps for the API and the boxes.

**Out**

- Database backups of any kind, including a copy before migrating (owner's decision, 2026-12-03).
- Uploads backups.
- Moving to a managed database.
- CI and monitoring (CR-055).

## Acceptance criteria

- After a deploy, running the rollback command brings the previous version back within a minute,
  even when the deploy ran a migration.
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
| Build / rollout | server folder layout changes once (`releases/<commit>` + `current`); nginx/pm2 paths updated. Recorder box install script gains log rotation (new boxes; existing boxes by hand) |
| Permissions | none |
| Existing users | none |
| Size | M: deploy script rewrite, secretBox change with tests, migration rule in the backend conventions, runbook updates |

## Risks accepted

- **No database backup.** If the API server's disk or database is lost, every company, venue,
  booking, payment record and stored Xendit key is lost with it, and a bad migration can't be
  undone. The owner accepted this on 2026-12-03. Revisit when the first paying company goes live.

## Open questions

- [x] Where do off-site backups go? **None — no database or uploads backups** (owner, 2026-12-03).
- [x] Who holds `DEVICE_SECRET_KEY` outside the server? **DGSI's password manager** (1Password / Bitwarden), shared with one other trusted person.
- [x] Managed MySQL with point-in-time recovery? **No.**
- [x] Rollback after a migration? **Migrations must be backward compatible so code rolls back alone** (no dump to restore).

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-03 | Approved with PLAN-011; backups taken out of scope by the owner |
