# BUG-057 · API tests fail when the dev .env sets APP_NAME — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced with the steps in bug.md (local `.env` has `APP_NAME="DiGiSports Cam"`)
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] `back/tests/helpers/testApp.js` `loadTestEnv()`: pin `APP_NAME: "DGSports"`

## Check nothing else broke

- [x] Searched for other `process.env.APP_NAME` readers (`linkPreview.js`, `mailer/templates.js`); both now get the pinned value under test

## Wrap-up

- [x] `cd back && npm run lint` passes
- [x] `cd back && npm test` passes with the dev `.env` unchanged
- [x] No changelog entry: test-harness only, nothing ships to users
- [x] `bug.md` status set to `Fixed`, Resolution filled
