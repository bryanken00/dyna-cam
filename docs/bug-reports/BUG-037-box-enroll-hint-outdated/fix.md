# BUG-037 · Recorder box enrolment messages point to a key that no longer exists — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced with the steps in bug.md (the log above, 2026-12-01)
- [x] Root cause confirmed and written in bug.md

## Fix

- [x] `edge/src/credentials.js`: refused hint and 403 log name the company's Box enroll key (back office) and Admin → Venues → the venue → Venue ID → Copy
- [x] `edge/src/config.js`: the same in the `.env` checks and the `ENROLL_KEY_MIN` comment
- [x] `edge/test/config.test.js`: assert the new wording (and that the old name is gone)
- [x] `edge/.env.example`, `edge/README.md`, `docs/recorder-box-installation.md` and `-windows.md`: same wording

## Check nothing else broke

- [x] Searched `edge/` and `docs/` for `RECORDER_ENROLL_KEY` and `Setup → Venues`; other hits fixed or noted
- [x] No key or token is echoed in any changed message

## Wrap-up

- [x] `cd edge && npm run lint && npm test` passes (306/306)
- [x] The steps in bug.md show the new message (checked offline with a refused pair)
- [x] Changelog: noted in PLAN-008's unpublished entry (fixed before release, so no `fixed` entry)
- [x] `bug.md` status set to `Fixed`, Resolution filled
