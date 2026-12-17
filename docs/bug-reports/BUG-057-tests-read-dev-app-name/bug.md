# BUG-057 · API tests fail when the dev .env sets APP_NAME

> **Status:** Fixed · **Severity:** Low · **Reported:** 2026-12-17 · **Reported by:** Bryan (local `npm test` run)
> **Fix checklist:** [fix.md](fix.md)

## Summary

`cd back && npm test` fails 3 link-preview tests on a machine whose `back/.env` sets `APP_NAME`
to anything other than `DGSports`. The product itself is fine; the test run picks up the
developer's own `.env` value.

## Where

- **Tests:** `back/tests/link-preview.test.js`. These three fail: "gives an unknown, turned-off or
  malformed link the generic tags", "previews a tournament once it's out of Draft" and "previews
  an Open Play session".
- **Environment:** local, with `back/.env` holding `APP_NAME="DiGiSports Cam"` (the name from before
  the rename). CI has no `.env`, so it passes there.

## Steps to reproduce

1. Set `APP_NAME="DiGiSports Cam"` in `back/.env`.
2. `cd back && npm test`.

## Expected

All tests pass, whatever the developer's `.env` holds.

## Actual

805 tests pass and 3 fail: `og:title` is `'DiGiSports Cam'`, expected `'DGSports'`
(`assertGeneric`, `tests/link-preview.test.js:60`).

## Root cause

[`loadTestEnv()`](../../../back/tests/helpers/testApp.js) loads `back/.env` and then pins the
settings the tests rely on, but it doesn't pin `APP_NAME`. So
[`linkPreview.js:14`](../../../back/server/src/utils/linkPreview.js) (`process.env.APP_NAME || "DGSports"`)
takes the developer's value. BUG-056's fix run hit the same thing and noted it as unrelated.

## Resolution

`loadTestEnv()` now sets `APP_NAME: "DGSports"`, so the link previews and email templates under
test always use the product name, whatever is in `.env`.
