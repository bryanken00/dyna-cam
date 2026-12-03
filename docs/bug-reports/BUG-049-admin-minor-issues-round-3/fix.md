# BUG-049 · Admin portal: minor issues found in the 2026-12-03 review — Fix checklist

> Bug: [bug.md](bug.md)

## Fix (one line per item in bug.md)

- [x] Error panels: one shared `<QueryErrorAlert error onRetry title>` (reads `error.response?.data?.message`, then a friendly fallback, with Try again), used on every page listed — `QueryErrorAlert` + `utils/queryError.js`; back-office pages and the club members sheet too
- [x] Sidebar: one shared breakpoint constant (`< 992`) in BasicLayout and Sidebar; throttle `useWindowSize` (rAF or ~100 ms) — `MOBILE_NAV_BELOW` in `Sidebar.jsx`; rAF-throttled
- [x] Account Settings: remove NotificationSection until there's a real backend for it
- [x] `/components` route only when `import.meta.env.DEV`
- [x] `RowActions` trigger gets `aria-label="Row actions"` (or the row's name)
- [x] Tournament Start and Finish go through `confirm()` with what happens next ("registration closes", "results are final")

## Check nothing else broke

- [x] Searched `error.message` / `error?.message` in `front/src/pages` after the change; none left in an AlertDescription — 0 left
- [ ] Sidebar collapse/expand at 991, 992 and 993 px — to try in the browser (the sign-in limit blocked the first run)

## Wrap-up

- [x] `cd front && npm run lint && npm run build` passes — only the 9 older warnings
- [x] Changelog entry added (`type: fixed`, `ref: BUG-049`) — `docs/changelog/unpublished/2026-12-03-admin-small-fixes.md`
- [ ] `bug.md` status set to `Fixed`, Resolution filled — Resolution filled; status stays Open until the browser check
