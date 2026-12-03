# BUG-050 · Player app: minor issues found in the 2026-12-03 review

> **Status:** Fixed · **Severity:** Low · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI) — system review 2026-12-03
> **Fix checklist:** [fix.md](fix.md)

## Summary

Low-severity issues in the player app (`web-app/`) from the
[system review 2026-12-03](../../system-review-2026-12-03.md), grouped so each can be ticked
off on its own. Plan: [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md).

## Where

- **Page / screen / endpoint:** `web-app/src/**`, `web-app/public/site.webmanifest`, `web-app/index.html`
- **Environment:** all

## Steps to reproduce / Root cause

Each item names what's wrong and the code behind it.

1. **The sign-in prompt says "pay … at the desk".** There is no paying at the desk since
   CR-046 (online only), but
   [SignInPrompt.jsx:12](../../../web-app/src/components/player/SignInPrompt.jsx#L12) still says
   "Pick your hours at any venue near you, pay online or at the desk."
2. **Escaped text shows as `&amp;`.**
   - The API stores text through sanitize-html, so a session named "Mon & Wed" arrives as
     `Mon &amp; Wed`.
   - The notification list renders `n.title` and `n.body` raw
     ([NotificationBell.jsx:111-117](../../../web-app/src/components/player/NotificationBell.jsx#L111-L117)),
     and so does the signed-in name on Book
     ([Book/index.jsx:321](../../../web-app/src/pages/Public/Book/index.jsx#L321)).
   - Other fields already go through `decodeHTML`.
3. **The manifest disagrees with the page.**
   - [site.webmanifest](../../../web-app/public/site.webmanifest) has `theme_color` `#174F8A`,
     while `index.html:19-20` sets `#F4F7FB` (light) and `#0B2333` (dark).
   - The manifest has no `id` or `scope`, so an installed app's identity depends on
     `start_url`.

## Expected

Each item behaves as its fix line in [fix.md](fix.md) describes.

## Actual

As listed above.

## Resolution

Fixed 2026-12-03 on `cr/review-2026-12-03-player` (all in `web-app/`):

1. `SignInPrompt.jsx`: "Pick your hours at any venue near you and pay online."
2. `decodeHTML` on the notification title and body (`NotificationBell.jsx`) and on the signed-in
   player's name on Book, in the account menu, the sidebar and Settings. Every page's own text
   (sessions, clubs, tournaments, teams, venues, courts) was already decoded in its `hooks.jsx`.
3. `site.webmanifest`: `id` and `scope` `/`, `theme_color` `#F4F7FB` (the light `theme-color` in
   `index.html`). `background_color` stays the brand blue of the splash.

Checked with `npm run lint && npm run build`.
