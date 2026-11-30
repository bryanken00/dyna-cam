# BUG-017 · The sign-in page's Go back link can open another site — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] Both `SignedIn` pages: accept only paths that match the API's rules (`[A-Za-z0-9_/-]` path under the allowed roots, no `\`), else `/me/games`
- [x] Confirm in a browser before and after — after only: headless Chrome on both apps, crafted links go to `/me/games`, real return paths kept; the pre-fix redirect wasn't reproduced

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] Other client-side redirects that take a `next`/`return` value (`?next=` on Profile)

## Wrap-up

- [x] `cd front && npm run lint && npm run build` passes
- [x] `cd web-app && npm run lint && npm run build` passes
- [x] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-017`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
