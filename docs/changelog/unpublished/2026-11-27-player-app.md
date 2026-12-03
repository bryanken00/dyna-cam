---
type: added
impact: minor
audience: user
ref: PLAN-009
---

Players get their own DGSports app. On a computer or tablet its places are in a sidebar on the
left; on a phone they're in a bottom tab bar (Discover, Play, Clubs, Profile). In it they can find a venue near them, book and pay, check in, cancel or move a booking,
see their games, and edit their profile. Links in booking emails and the return from paying or
signing in now open it, and the old booking addresses still work. Each section opens on a
blue court banner with what's on (for example how many Open Play sessions are today), and Open
Play shows each session's places as a paddle rack.

## Dev notes

- web-app/: new player app (port 4022, `npm run dev`; `/api/v1` proxied to the API). Copy
  `.env.example` → `.env`: `VITE_API_URL`, `VITE_MAIN_APP_URL` (the main app's origin, for game
  pages), `VITE_STORE_KEY`. Production: serve its `dist/` on its own domain and proxy `/api/v1`
  and `/public/uploads` to the API, as for the main app.
- back/: new `PLAYER_APP_URL` (`utils/clips.js` `playerAppUrl()`). It's where venue booking links,
  booking links in emails, the Xendit return and the end of a Google sign-in go. Empty = `APP_URL`
  (nothing changes). Add the player app's origin to `ALLOWED_ORIGINS`. A sign-in may now also
  return to `/me/profile`. Test: `tests/player-app-url.test.js`.
- front/: new `VITE_PLAYER_APP_URL`. Set it and `/book…`, `/booking/…`, `/me/games`,
  `/me/profile` and `/signed-in` redirect there with the same path and query
  (`components/PlayerAppRedirect.jsx`). Leave it empty until the player app is live.
- Turn it on in this order: deploy web-app/, set `PLAYER_APP_URL` on the API, then
  `VITE_PLAYER_APP_URL` on front/ and rebuild front/.
- Venue booking links already shown in Admin are rebuilt from `PLAYER_APP_URL` the next time the
  page loads. Signs or QR codes already printed with the old `/book/…` address keep working
  through the redirect.
- BUG-015 (fixed before release): web-app keeps one player session across tabs — tabs adopt each other's rotated refresh token (`storage` event), refresh one at a time (Web Locks, falling back to re-reading storage), and a refresh that lands after sign-out is dropped and revoked. Two open tabs no longer sign the player out everywhere.
- BUG-015 (round 2): a stale tab can't write its old token back (only sign-in / refresh / sign-out write it), a page back from the browser's cache re-reads it, sign-out waits for a refresh in flight, and the refresh times out after 15 s.
- BUG-048 (fixed before release): web-app/: Join / Pay (Open Play), Register / Pay (tournaments) and check-in stay busy until the next page has opened, and tappable again after Back (`hooks/useLeavingPage.js`); requests give up after 25 s (photo upload 2 min) with "Couldn't reach DGSports"; a page that failed to download reloads once by itself, then offers Try again on the same address (a boundary per route); Book dims the hours and shows "Updating…" while a new date loads.
- BUG-050 (fixed before release): web-app/: the sign-in prompt no longer mentions paying at the desk; notifications and the signed-in name (Book, sidebar, Settings, account menu) show "&" instead of `&amp;`; `site.webmanifest` has `id` / `scope` `/` and `theme_color` `#F4F7FB` like `index.html`.
