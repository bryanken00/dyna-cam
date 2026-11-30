# BUG-018 · A player can be signed in to someone else's account (login CSRF) — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] `/start`: set an HttpOnly, SameSite=Lax nonce cookie and put its hash in `state`; `/callback`: refuse when they don't match
- [x] Or use the app flow's verifier/challenge on the web too (web-app keeps the verifier in sessionStorage)
- [x] API test: a callback without the starting browser's nonce is refused

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] The app sign-in (`?app=1`) and the staff Drive connect still work

## Reopened 2026-11-30 (QA round 2)

- [ ] `/signed-in`: when the page has a code but no secret for it, say so plainly ("Finish signing in on the same site you started — try again here") with a button that restarts sign-in on this origin, instead of "took too long"
- [ ] Document that `PLAYER_APP_URL` must be the exact origin players use; set it locally (`http://localhost:4022` with the player app) and warn at API start-up when it differs from `ALLOWED_ORIGINS`' entries in an obvious way
- [ ] `GoogleSignInButton`: skip the handler when a modifier key is held or it isn't a primary click; a `/start` without `bind` lands on a plain "Start signing in again" page, not "expired"
- [ ] Lint / tests / build pass again; `bug.md` back to `Fixed` with the Resolution updated

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-018`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
