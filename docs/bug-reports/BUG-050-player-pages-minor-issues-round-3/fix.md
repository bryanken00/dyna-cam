# BUG-050 · Player app: minor issues found in the 2026-12-03 review — Fix checklist

> Bug: [bug.md](bug.md)

## Fix (one line per item in bug.md)

- [x] SignInPrompt copy: "Pick your hours at any venue near you and pay online."
- [x] `decodeHTML` on notification title / body and the signed-in name on Book — also the sidebar, Settings and account menu
- [x] Manifest: `id: "/"`, `scope: "/"`, `theme_color` matching the light theme colour in `index.html`

## Check nothing else broke

- [x] Searched `web-app/src` for other user-entered text rendered without `decodeHTML` (session, club, tournament, team names) — pages decode in their `hooks.jsx`; only the player's own name was raw (sidebar, Settings) — now decoded
- [x] Searched for other "desk" / "counter" / "cash" copy — only paying there was wrong (the Book page's old comment, fixed). "Book at the front desk" stays (staff can still book), Open Play's "Check in at the desk" is right, and `paidAtDesk` is for older bookings

## Wrap-up

- [x] `cd web-app && npm run lint && npm run build` passes
- [x] Changelog entry added (`type: fixed`, `ref: BUG-050`) — a line in `2026-11-27-player-app.md` (not yet released)
- [x] `bug.md` status set to `Fixed`, Resolution filled
