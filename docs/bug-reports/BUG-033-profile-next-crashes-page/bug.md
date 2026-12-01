# BUG-033 · A crafted Profile link crashes the page (weak `next` check)

> **Status:** Fixed · **Severity:** Low · **Reported:** 2026-11-30 · **Reported by:** QA review round 2 (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

The Profile page accepts any `next` that starts with `/` (the check BUG-017 replaced on the sign-in page); `/me/profile?next=/%5Cevil.example` makes the router throw and shows "Something went wrong". Not an open redirect — the router refuses to leave the site — but a broken page from a link.

## Where

- **Page / screen / endpoint:** player app and front → `/me/profile?next=…`
- **Account / role:** anyone opening such a link
- **Environment:** all

## Steps to reproduce

1. Open `/me/profile?next=/%5Cevil.example`.

## Expected

The profile page, returning to `/me/games` after saving.

## Actual

The "Something went wrong" error screen.

## Root cause

[hooks.jsx:22-23](../../../front/src/pages/Public/Profile/hooks.jsx#L22) and
`web-app/src/pages/Public/Profile/hooks.jsx:30` use the old `safeNext`; `<Navigate to={next}>` /
`navigate(next)` throw on an external-looking path. Found in QA round 2, reproduced in headless Chrome.

## Resolution

The allow-list `safeNext` moved to `utils/safeNext.js` in each app and is used by the sign-in and Profile pages.
