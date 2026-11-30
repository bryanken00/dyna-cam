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

## Reopened 2026-11-30 (QA round 2)

**Regressions from the fix** (round-2 QA, both apps):

1. **Sign-in fails when Google returns to a different address than the one it started on.** The
   per-tab secret is in `sessionStorage`, which belongs to one origin. The API sends the player
   back to `PLAYER_APP_URL` (or `APP_URL` when empty) — so starting on `localhost` and returning
   to the LAN IP, starting on the player app (4022) while `PLAYER_APP_URL` is empty (back to 4020),
   or `www` vs the bare domain in production, finds no secret: the code is burned and the player
   sees "That sign-in took too long", every time. Before the fix this worked.
2. **New tab / modifier clicks.** The link's `href` has no `bind`, so middle-click, long-press
   "Open in new tab" or a copied link land on "That sign-in took too long"; Ctrl/Cmd/Shift-click is
   forced into the same tab (`preventDefault` + `location.assign`)
   ([GoogleSignInButton.jsx:57](../../../web-app/src/components/player/GoogleSignInButton.jsx#L57), same in `front/`).

## Resolution

Round 2: `/signed-in` with a code but no secret in this tab (started on another address) shows "Finish signing in where you started" with a fresh sign-in button and doesn't spend the code; a `/start` without `bind` lands on "Sign in again" (`error=restart`); modifier / middle clicks are left to the browser; `back/.env.example` says `PLAYER_APP_URL` must be the exact address players use (locally `http://localhost:4022`).

A web sign-in is bound to the tab that starts it: the Google button makes a per-tab secret (sessionStorage) and sends it as `bind` to `/auth/google/start`; the API keeps its hash as the sign-in code's challenge; `/signed-in` redeems the code with the secret. A start without `bind` is sent back to try again; the state now records `app` explicitly. Chosen over a nonce cookie because `/start` and the callback can be on different hosts. Tests in `back/tests/player-sign-in.test.js`.
