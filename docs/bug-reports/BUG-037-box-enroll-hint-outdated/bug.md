# BUG-037 · Recorder box enrolment messages point to a key that no longer exists

> **Status:** Fixed · **Severity:** Low · **Reported:** 2026-12-01 · **Reported by:** bryanken00
> **Fix checklist:** [fix.md](fix.md)

## Summary

When the recorder box can't enrol, its messages say `ENROLL_KEY` must be "exactly the API's
`RECORDER_ENROLL_KEY`" and that the venue ID is under "Admin → Setup → Venues". Neither is true
any more: since PLAN-008 phase F the key is the venue's **company's Box enroll key** from the back
office, and Venues is its own sidebar item (CR-019). Whoever sets up a box is sent looking for a
setting that doesn't exist.

## Where

- **Page / screen / endpoint:** recorder box start-up log (`edge/`), enrolment (`POST /api/v1/pair/enroll`)
- **Account / role:** whoever installs the box
- **Environment:** local (standalone branch, API on the same machine)
- **Recorder box (edge only):** DynaCamRecorder/1.0.0, macOS dev machine

## Steps to reproduce

1. Rebuild the local database (`npm run db:data` in `back/`) so no company has an enroll key.
2. Start the box with an `ENROLL_KEY` that isn't a company's key: `npm run start` in `edge/`.

## Expected

The message says to use the company's Box enroll key from the back office (Companies → the company
→ Box enroll key) and where to copy the venue's ID in Admin.

## Actual

```
ERROR [enroll] The API already refused this ENROLL_KEY / VENUE_ID — not sending them again. Check
that ENROLL_KEY is exactly the API's RECORDER_ENROLL_KEY and VENUE_ID is the venue's ID
(Admin → Setup → Venues → the venue → Copy ID), then restart.
```

## Root cause

The box's messages were written for PLAN-002's single shared `RECORDER_ENROLL_KEY` and weren't
updated when PLAN-008 phase F replaced it with per-company keys (the API now answers a wrong key or
venue with 400, and no longer has an "enrolment off" 403):

- [edge/src/credentials.js:67-69](../../../edge/src/credentials.js) `REFUSED_HINT` — "the API's RECORDER_ENROLL_KEY", "Admin → Setup → Venues"
- [edge/src/credentials.js:95](../../../edge/src/credentials.js) the 403 log — "RECORDER_ENROLL_KEY is not set there"
- [edge/src/config.js:65,80-81,86,91,96](../../../edge/src/config.js) — the same two phrases in the `.env` checks
- [edge/test/config.test.js:86](../../../edge/test/config.test.js) asserts the old wording
- Same text in `edge/.env.example`, `edge/README.md` and `docs/recorder-box-installation.md` (Mac)

## Resolution

The box's enrolment messages, its test, `.env.example`, the box README and both install guides now
name the company's **Box enroll key** (back office → Companies → the company) and
**Admin → Venues → the venue → Venue ID → Copy**. Wording only; enrolment works as before. Logged in
PLAN-008's unpublished changelog entry (fixed before release).
