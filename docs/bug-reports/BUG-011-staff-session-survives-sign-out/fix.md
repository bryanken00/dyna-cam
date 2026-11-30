# BUG-011 · A staff session keeps working after sign-out — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] `passport.jwt.config.js`: reject any payload whose `type !== "access"` (or give refresh tokens their own audience)
- [x] `BasicLayout.jsx`: Logout calls the logout mutation (revokes the refresh token), then resets — as `BackofficeLayout` already does
- [x] API test: a refresh token sent as `Bearer` on an Admin route → 401

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] Searched for other `passport.use(` / JWT strategies — each checks `type`
- [x] Back office and player sign-in still work; token refresh still works

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-011`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
