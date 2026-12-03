---
name: backend-conventions
description: The non-negotiable conventions for this repo's Node + Express + MySQL API (back/) — the authenticated req.user context, the company scope (PLAN-008: every Admin query filtered by req.user.companyId) and the Owner-protection rule, req.db query vs conn.execute return shapes and the transaction template, table/business-ID/UUID/timestamp schema rules and migrations (schema.sql is frozen; every change is a new, immutable migration), Zod validators and the _helpers.js optional-field wrappers, permission gating via checkPermission, and the upload path + signed-link convention. Load BEFORE writing or editing anything under back/server or back/database — any controller, route, validator, middleware, migration, schema change, or upload handler. Also load when reviewing backend code or answering how the API is structured.
---

# Backend conventions (`back/`)

Node + Express · MySQL via a custom `Database` class wrapping `mysql2/promise`
(`server/config/database.js`, injected as `req.db`) · Passport JWT · Zod validators.
One Admin portal over one shared dataset — the seeded **Owner** role and its accounts are the only
records the API hides.

These rules are **non-negotiable** unless the user says otherwise. Reference implementation:
`server/src/controllers/v1/admin/roles.controller.js`.

## Read the doc for the area you're touching

Read it **before** writing code. A new endpoint typically needs auth-context + db-patterns +
validators + permission-gating; a schema change needs schema-conventions.

| Doc | Read it when |
| --- | --- |
| [auth-context.md](references/auth-context.md) | Any protected endpoint — the `req.user` fields, `requireAuth`, the Owner-protection rule, accounts created for someone else, audit logging. |
| [db-patterns.md](references/db-patterns.md) | Any query. The `req.db.query` vs `conn.execute` return shapes, the transaction template, race-safe check-then-insert, soft-delete filtering. |
| [schema-conventions.md](references/schema-conventions.md) | Adding or changing a table/column — table structure, business IDs, `SELECT UUID()`, timestamps, phone columns, FKs, soft deletes, migrations. |
| [validators.md](references/validators.md) | Any POST/PUT/PATCH, or a GET with query filters. Schema naming, the `_helpers.js` wrappers, `optionalPhone()`. |
| [permission-gating.md](references/permission-gating.md) | Any route group — one module/submodule permission per group, GET = read / mutations = write, the Owner-role rules. |
| [file-uploads.md](references/file-uploads.md) | Anything writing to `public/uploads/` — the `admin/` path convention, per-user folders, signed links, ownership checks. |
| [testing.md](references/testing.md) | Adding an endpoint or fixing a bug — how `npm test` works (throwaway database + the real app), the `startTestApp()` helpers (`owner()`, `createStaff()`), and the deleted-/Owner-record 404 test every by-ID endpoint needs. |

## Rules that are violated most often

Load the relevant doc for the detail; these are the ones worth knowing cold.

- **Return shapes differ.** `req.db.query(...)` gives **rows directly**;
  `conn.execute(...)` gives **`[rows, fields]`** — always `const [rows] = …`. Mixing them silently
  hands you a `FieldPacket` where you expected a row.
- **Never `req.db.query` inside a transaction** — it takes a different connection and isn't part
  of it. Use `conn.execute`.
- **Transaction template:** `let conn;` *before* the `try` (or rollback hits a ReferenceError),
  `req.db.rollback(conn)` in the `catch`, `req.db.commit(conn)` before success, and **never** a
  manual `conn.release()` — commit and rollback both release.
- **Check-then-insert needs one transaction with `FOR UPDATE`**, or two concurrent requests both
  pass the check before either inserts.
- **Never trust a client-sent `accountId` for "who is calling".** The caller is `req.user`.
- **Every Admin query is scoped to `req.user.companyId`** (PLAN-008, `utils/companyScope.js`):
  company tables filter `companyId = ?`, venue children use `inCompanyVenues()`; another
  company's record is a 404 and an ID the client sends is checked before it's used. Each module
  gets a cross-company test.
- **The Owner is invisible to the Admin portal.** Any query that lists, returns, edits, deletes or
  assigns a role or user joins `roles` and adds `roleName != 'Owner'`; an Owner (or Deleted)
  record's ID returns 404 like a missing one.
- **IDs come from MySQL** — `SELECT UUID()`, never `crypto.randomUUID()`, `uuidv4()`, or
  `role_${Date.now()}`. Generate inside the transaction with `conn.execute`.
- **Timestamps come from `getCurrentTimestampLocal()`** (Asia/Manila) — never `NOW()`,
  `new Date()`, or `moment()`. Set both `dateCreated` and `dateUpdated` on INSERT, and
  `dateUpdated` on every UPDATE.
- **Soft delete only.** `status = 'Deleted'`, never `DELETE FROM`. No status filter →
  `WHERE status != 'Deleted'`; an explicit `?status=Deleted` shows them.
- **Business IDs, not `id`.** The auto-increment `id` never leaves the database; FKs reference the
  business ID column.
- **Validation is middleware, never inline** — `validateBody`/`validateQuery`/`validateParams`
  before the handler, so a 400 returns before touching the database.
- **Optional fields need a `_helpers.js` wrapper.** Clients send `""` (HTML forms), `null` (JSON),
  or omit the key for the same "no value"; a bare `.optional().nullable()` rejects the `""`. Query
  filters use `queryEnum` / `queryEnumDefault` / `queryInt` or a cleared filter 400s the whole
  list. Every phone uses `optionalPhone()`, which also normalises to `09XX XXXX XXX` before the
  controller sees it — controllers never format a phone.
- **One permission per route group.** Sub-actions reuse the parent's. GET = `read`, mutations =
  `write`. Middleware order is `checkPermission` → `validate*` → `catchAsync`.
- **Never invent a permission** that isn't in the `permissions` table.
- **Whitelist any interpolated sort column** — it isn't a bound parameter.
- **Every response goes through `res.sendSuccess(message, data, status)` / `res.sendError`.** Both
  accept a number in the second slot as the status code.
- **Never edit `database/schema.sql`** — it is the frozen baseline. Every schema change (table,
  column, index, ENUM, FK, backfill) is a **new numbered migration** in `database/migrations/`.
- **An implemented migration is immutable** — once committed or applied, never edit, rename or
  delete it, even to fix it. Write a new migration instead. The real schema is `schema.sql` +
  every migration in order.
- **A migration is backward compatible** (CR-054): a deploy rolls back by switching code, never
  by restoring the database (there are no backups), so the previous release must run on the
  migrated schema. Add, never drop or rename in the same release — see schema-conventions Rule 3.
- **Mount protected route groups with the index file's `requireAuth`** — the JWT check plus the
  pending-password-change guard — never a bare `passport.authenticate`.
- **An account created for someone else** is inserted with `mustChangePassword = 1`, and its
  password goes through `newPassword()` (schema) and `passwordProblem()` (handler).
- **Device, paired-app, pairing and public routes have no `req.user`.** `/api/v1/device/*` sits
  behind `requireDevice` (`middlewares/deviceAuth.middleware.js`) and `/api/v1/app/*` behind
  `requirePairedApp` (`middlewares/pairedAppAuth.middleware.js`): scope every query to
  `req.device.venueId` / `req.pairedApp.sessionId` (a paired device sees only its own session)
  and answer anything else with 404.
  `/api/v1/pair/*` trades a session's 6-digit key (`utils/pairing.js`, stored as a keyed HMAC),
  or a recorder box's company enroll key (`/pair/enroll`: looked up by its SHA-256 in
  `companies.enrollKeyHash`, only for that company's Active venues — PLAN-008 phase F), for a token:
  keep its per-IP and global limits, and send every token-bearing reply with
  `noIdempotencyCache(res)`. `/api/v1/public/*` has no auth at all: return only what the
  player's page shows (no business IDs, no camera details), rate-limit writes, and validate the
  token param with `validateParams`. Neither uses `checkPermission` or `auditTrail` (both need a
  user). Tokens that grant access come from `utils/crypto/tokens.js`, never `SELECT UUID()`.
- **Upload paths are never returned bare.** Wrap them in `signUploadUrl()`; accept them with
  `optionalUploadPath()`; check `canAccessUpload()` before saving one the client sent.
- **New by-ID endpoints get a 404 test** in `back/tests/` — a Deleted (and, where relevant,
  Owner-owned) record's ID returns 404 and the row is unchanged. Run `npm test` before reporting
  done.

## Related

- Building a whole new CRUD module? Use the **`new-module`** skill — it drives this one plus the
  frontend half in the right order.
- Frontend conventions live in the **`frontend-conventions`** skill.
- Cross-cutting facts (response envelope, business IDs, soft deletes, phone format) are in the
  repo-root `CLAUDE.md`.
