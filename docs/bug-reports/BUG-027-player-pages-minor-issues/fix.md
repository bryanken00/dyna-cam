# BUG-027 · Player pages: minor issues found in QA — Fix checklist

> Bug: [bug.md](bug.md)

## Fix (one line per item in bug.md)

- [ ] Server validation errors read "Validation failed"
- [ ] Tournament page: one team-name input for every division; "Team Team Ana"
- [ ] My games stale after cancel / move
- [ ] Leave club / Follow fail silently; Leave and Withdraw can double-submit
- [ ] My games "Booking details" leaves the app
- [ ] Sign in offered when Google sign-in is off
- [ ] A Waiting game's page never updates when recording starts
- [ ] Pay / Book buttons stay spinning after Back from checkout
- [ ] Live view blames the Wi-Fi when the page is https and the box http
- [ ] Live view may stay on a spinner after a link renewal with sound on

## Wrap-up

- [ ] `cd front && npm run lint && npm run build` passes
- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-027`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
