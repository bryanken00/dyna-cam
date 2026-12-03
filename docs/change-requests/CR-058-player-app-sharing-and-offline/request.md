# CR-058 · Player app: better shared links, works on weak signal, lighter pages

> **Status:** In progress · **Requested:** 2026-12-03 · **Requested by:** bryanken00, DGSI · **Size:** L
> **Checklist:** [checklist.md](checklist.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) · **Related:** PLAN-009 (player app), CR-052 (player photo), [system review 2026-12-03](../../system-review-2026-12-03.md)

## Requested change

- When a venue's booking link, a tournament or an Open Play session is shared on Messenger or
  Facebook, the preview shows that venue or event (name, picture, date), not just "DGSports".
- Each page has its own browser tab title.
- The app opens, and shows a friendly "you're offline" page, on weak signal at the court, and
  installs cleanly as an app.
- A large phone photo can be used as a profile picture.
- The pages load less on mobile data.

## Today

- Every shared link previews as "DGSports" with the same description. The page has one fixed
  title and no Open Graph tags.
- No page sets its own title.
- There's no service worker. With weak signal the app shows a blank page, and there's no offline
  page.
- The install manifest has no `id` or `scope`.
- Profile pictures over 5 MB are refused, and many phone camera photos are bigger.
- Venue logos on Discover load at full size with no reserved space.
- The Play tab sends about 9 requests when it first opens.

## Why

In the Philippines, links are mostly passed around on Messenger and Facebook. A preview that
names the venue or tournament gets far more taps than a generic one. Players use the app at the
court, where signal is often weak.

## Scope

**In**

- Link previews (title, description, image) for `/book/:token`, `/events/:key` and
  `/open-play/:token`.
- A page title for every route.
- A service worker with the app shell cached and an offline page.
- Manifest `id` and `scope`.
- Resizing a profile photo in the browser (about 1024 px) before upload.
- Venue logos lazy-loaded with a set size.
- Fewer Play-tab requests on first load.

**Out**

- Push notifications (a separate plan; the service worker makes them possible later).
- Caching API data for offline booking.

## Acceptance criteria

- Pasting a venue booking link, tournament link or Open Play link into Messenger shows that
  venue's or event's name and picture.
- The browser tab shows the page's name (e.g. "Book · Smash Point BGC").
- With the phone offline, opening the installed app shows an offline page with Try again, not a
  blank screen.
- A 12 MB camera photo can be set as a profile picture, and it uploads quickly.
- Discover doesn't jump around as logos load.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Player app: every route (titles), Discover, Profile, Play; `index.html`, `public/site.webmanifest` |
| Data | None (no migration) |
| Build / rollout | Previews need the server to answer crawlers with filled-in tags: an API route that returns `index.html` with OG tags (nginx routes those three paths to it), or nginx `sub_filter`. Runbook nginx section (`docs/cloud-deployment-runbook.md` §nginx) changes. A service worker needs a cache-busting update plan so players aren't stuck on an old version. |
| Permissions | None |
| Existing users | None breaking. After the first visit, the app loads from the service worker cache. |
| Size | L: server-side tags plus nginx, the service worker and its update flow, plus several small UI items |

## Open questions

- [x] Where are OG tags filled in? **An API route** (`GET /og/...` → small HTML with the tags, then the app), which nginx sends only link-preview bots to; no business IDs, courts by hashed key (default taken 2026-12-03).
- [x] Service worker update? **Prompt "New version — reload"** so a player mid-booking isn't reloaded under them (default taken 2026-12-03).
- [x] `vite-plugin-pwa`? **Yes** (default taken 2026-12-03).

## Revisions

- 2026-12-03 — Built: link previews from `GET /api/v1/og/…` (nginx sends only link-preview crawlers there; the venue logo as a 30-day signed link, else the app icon), page titles on every route, a Workbox service worker via `vite-plugin-pwa` 2.0.0 (offline page, "New version — Reload", nothing from `/api` or `/public/uploads` cached; `index.html` isn't precached so the installed app never opens offline into a stuck page), the profile photo resized in the browser, lazy venue logos, and a lighter Play tab (9 → 4 requests on first load when the history is below the fold and nothing is to come; up to 8 on a short phone with bookings to come, 2026-12-03). Status → In progress until the acceptance checks on a real phone and Facebook's Sharing Debugger after deploy.

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-03 | Approved with PLAN-011 |
