# BUG-017 · The sign-in page's Go back link can open another site

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

`/signed-in?error=…&next=/%5Cevil.com` passes the page's `next` check, and its Go back link opens `https://evil.com` — an open redirect usable for phishing from a DGSports link.

## Where

- **Page / screen / endpoint:** player app and front → `/signed-in` (error state) → Go back
- **Account / role:** anyone (no login)
- **Environment:** all browsers

## Steps to reproduce

1. Open `http://localhost:4022/signed-in?error=failed&next=/%5Cevil.com`.
2. Tap Go back.

## Expected

Go back stays inside the app (`/me/games` for anything not a player page).

## Actual

Hypothesis (from react-router 8.5.0's code, not yet tried in a browser): the link renders as a plain `<a href="/\evil.com">`, which browsers open as `https://evil.com`.

## Root cause

Hypothesis — confirm in a browser. [index.jsx:18-19](../../../web-app/src/pages/Public/SignedIn/index.jsx#L18) (and
[index.jsx:18](../../../front/src/pages/Public/SignedIn/index.jsx#L18)) accept any `next` that starts with `/` and
not `//`. react-router treats `/\` like `//` (its absolute-URL regex matches `[\\/]{2}`),
resolves it to another origin and renders an external `<a>` (`:89`). The API's own
`safeReturnPath` (`back/server/src/utils/googleSignIn.js`) is strict and rejected every probe.

## Resolution

Both `SignedIn` pages accept a return path only under the player pages, with the API's character rules (`front/` and `web-app/src/pages/Public/SignedIn/index.jsx`). `/\evil.com` now resolves to `/me/games`. The original redirect wasn't reproduced in a browser (the headless probe didn't render the page); the fix refuses that input either way.
