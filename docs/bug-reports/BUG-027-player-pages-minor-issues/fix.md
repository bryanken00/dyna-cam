# BUG-027 · Player pages: minor issues found in QA — Fix checklist

> Bug: [bug.md](bug.md)

## Fix (one line per item in bug.md)

- [x] Server validation errors read "Validation failed"
- [x] Tournament page: one team-name input for every division; "Team Team Ana"
- [x] My games stale after cancel / move
- [x] Leave club / Follow fail silently; Leave and Withdraw can double-submit
- [x] My games "Booking details" leaves the app
- [x] Sign in offered when Google sign-in is off
- [x] A Waiting game's page never updates when recording starts
- [x] Pay / Book buttons stay spinning after Back from checkout
- [x] Live view blames the Wi-Fi when the page is https and the box http
- [x] Live view may stay on a spinner after a link renewal with sound on

## Reopened 2026-11-30 (QA round 2)

- [x] `GoogleSignInButton`: let a caller ask for nothing (`hideWhenOff`) where its own text already explains it; use that on SignedIn and the prompts
- [x] Lint / tests / build pass again; `bug.md` back to `Fixed` with the Resolution updated

## Wrap-up

- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [x] Changelog entry added (`type: fixed`, `ref: BUG-027`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
