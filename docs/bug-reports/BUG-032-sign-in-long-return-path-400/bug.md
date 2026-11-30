# BUG-032 · Signing in from a venue's booking page with 9+ hours picked shows a raw error

> **Status:** Fixed · **Severity:** Low · **Reported:** 2026-11-30 · **Reported by:** QA review round 2 (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

The booking page sends its picked hours along as the sign-in's return path; with about 9 or more picks the path passes 300 characters and the sign-in start answers with a raw JSON 400 page. Under the limit but near it, the picks are silently dropped.

## Where

- **Page / screen / endpoint:** player app and front → `/book/:token` → pick 9+ hours → Sign in with Google · `GET /api/v1/auth/google/start`
- **Account / role:** a signed-out player
- **Environment:** all

## Steps to reproduce

1. Pick 9 hours on a venue's booking page while signed out, tap Sign in with Google.

## Expected

Google's sign-in, and back to the page with the picks.

## Actual

A raw `{"success":false,"message":"Invalid query parameters"…}` page.

## Root cause

`return: z.string().max(300)` in [player.validator.js:10](../../../back/server/src/validators/player.validator.js#L10);
the return path is built in `Book/hooks.jsx` (`signInReturnPath`) with ~29 characters per pick.
`safeReturnPath` also caps at 300 and falls back to `/me/games`. Pre-existing; found in QA round 2,
reproduced with curl.

## Resolution

The sign-in `return` is never a 400: an over-long one is dropped (default page); the limit is 1000 characters (about 33 picked hours) in the validator, `safeReturnPath` and both apps' `safeNext`, and the encrypted state may be up to 4096. Test added to `back/tests/player-sign-in.test.js`.
