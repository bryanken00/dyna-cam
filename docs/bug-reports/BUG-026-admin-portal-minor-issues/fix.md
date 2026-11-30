# BUG-026 · Admin portal: minor issues found in QA — Fix checklist

> Bug: [bug.md](bug.md)

## Fix (one line per item in bug.md)

- [ ] Payments shows Open Play and Tournament payments as "Replay"
- [ ] Users / Roles stat cards count only the current page
- [ ] Audit Trail module filter misses most modules
- [ ] Staff without Dashboard land on Access Denied after login
- [ ] Account menu loses role and company after a profile save
- [ ] Waiting games stop the Sessions list auto-refresh
- [ ] Open Play queue End game with one score saves no score, silently
- [ ] Booking search by phone needs the spaces
- [ ] Times use the browser's time zone
- [ ] Error states show the wrong message
- [ ] Deleting the last row on the last page leaves an empty page
- [ ] Forms miss backend limits / show buttons the API refuses

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-026`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
