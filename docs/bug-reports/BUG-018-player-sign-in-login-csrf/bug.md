# BUG-018 · A player can be signed in to someone else's account (login CSRF)

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

The web Google sign-in isn't tied to the browser that started it, so an attacker can send a victim a sign-in link that logs them in as the attacker; the victim's bookings, phone and payments then land in the attacker's account.

## Where

- **Page / screen / endpoint:** `/api/v1/auth/google/start` → `/callback` → `/signed-in?code=…`
- **Account / role:** any player
- **Environment:** all (code-level)

## Steps to reproduce

1. Attacker starts a Google sign-in with their own account and stops at the callback URL (valid ~10 min).
2. Victim opens that URL.

## Expected

Refused — the sign-in wasn't started in the victim's browser.

## Actual

The victim is signed in as the attacker.

## Root cause

[googleSignIn.js:223-243](../../../back/server/src/utils/googleSignIn.js#L223) and
`back/server/src/controllers/v1/auth/google.controller.js`: the encrypted `state` carries the
return path but isn't bound to the starting browser (no cookie or nonce), and the 60-second
`/signed-in?code=` is a bearer code on the web flow. The app flow (`?app=1`) already binds the
code to a PKCE-style verifier; the web flow doesn't.

## Resolution

A web sign-in is bound to the tab that starts it: the Google button makes a per-tab secret (sessionStorage) and sends it as `bind` to `/auth/google/start`; the API keeps its hash as the sign-in code's challenge; `/signed-in` redeems the code with the secret. A start without `bind` is sent back to try again; the state now records `app` explicitly. Chosen over a nonce cookie because `/start` and the callback can be on different hosts. Tests in `back/tests/player-sign-in.test.js`.
