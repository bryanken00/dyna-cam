# BUG-049 · Admin portal: minor issues found in the 2026-12-03 review — Fix checklist

> Bug: [bug.md](bug.md)

## Fix (one line per item in bug.md)

- [ ] Error panels: one shared `<QueryErrorAlert error onRetry title>` (reads `error.response?.data?.message`, then a friendly fallback, with Try again), used on every page listed
- [ ] Sidebar: one shared breakpoint constant (`< 992`) in BasicLayout and Sidebar; throttle `useWindowSize` (rAF or ~100 ms)
- [ ] Account Settings: remove NotificationSection until there's a real backend for it
- [ ] `/components` route only when `import.meta.env.DEV`
- [ ] `RowActions` trigger gets `aria-label="Row actions"` (or the row's name)
- [ ] Tournament Start and Finish go through `confirm()` with what happens next ("registration closes", "results are final")

## Check nothing else broke

- [ ] Searched `error.message` / `error?.message` in `front/src/pages` after the change; none left in an AlertDescription
- [ ] Sidebar collapse/expand at 991, 992 and 993 px

## Wrap-up

- [ ] `cd front && npm run lint && npm run build` passes
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-049`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
