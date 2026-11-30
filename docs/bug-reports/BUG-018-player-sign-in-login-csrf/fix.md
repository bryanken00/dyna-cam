# BUG-018 · A player can be signed in to someone else's account (login CSRF) — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] `/start`: set an HttpOnly, SameSite=Lax nonce cookie and put its hash in `state`; `/callback`: refuse when they don't match
- [ ] Or use the app flow's verifier/challenge on the web too (web-app keeps the verifier in sessionStorage)
- [ ] API test: a callback without the starting browser's nonce is refused

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] The app sign-in (`?app=1`) and the staff Drive connect still work

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-018`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
