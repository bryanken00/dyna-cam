# BUG-026 · Admin portal: minor issues found in QA — Fix checklist

> Bug: [bug.md](bug.md)

## Fix (one line per item in bug.md)

- [x] Payments shows Open Play and Tournament payments as "Replay"
- [x] Users / Roles stat cards count only the current page
- [x] Audit Trail module filter misses most modules
- [x] Staff without Dashboard land on Access Denied after login
- [x] Account menu loses role and company after a profile save
- [x] Waiting games stop the Sessions list auto-refresh
- [x] Open Play queue End game with one score saves no score, silently
- [x] Booking search by phone needs the spaces
- [x] Times use the browser's time zone
- [x] Error states show the wrong message
- [x] Deleting the last row on the last page leaves an empty page
- [x] Forms miss backend limits / show buttons the API refuses

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] Changelog entry added (`type: fixed`, `ref: BUG-026`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
