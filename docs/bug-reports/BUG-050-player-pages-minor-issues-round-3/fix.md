# BUG-050 · Player app: minor issues found in the 2026-12-03 review — Fix checklist

> Bug: [bug.md](bug.md)

## Fix (one line per item in bug.md)

- [ ] SignInPrompt copy: "Pick your hours at any venue near you and pay online."
- [ ] `decodeHTML` on notification title / body and the signed-in name on Book
- [ ] Manifest: `id: "/"`, `scope: "/"`, `theme_color` matching the light theme colour in `index.html`

## Check nothing else broke

- [ ] Searched `web-app/src` for other user-entered text rendered without `decodeHTML` (session, club, tournament, team names)
- [ ] Searched for other "desk" / "counter" / "cash" copy

## Wrap-up

- [ ] `cd web-app && npm run lint && npm run build` passes
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-050`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
