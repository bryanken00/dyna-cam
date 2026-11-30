# BUG-017 · The sign-in page's Go back link can open another site — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [ ] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Both `SignedIn` pages: accept only paths that match the API's rules (`[A-Za-z0-9_/-]` path under the allowed roots, no `\`), else `/me/games`
- [ ] Confirm in a browser before and after

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] Other client-side redirects that take a `next`/`return` value (`?next=` on Profile)

## Wrap-up

- [ ] `cd front && npm run lint && npm run build` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-017`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
