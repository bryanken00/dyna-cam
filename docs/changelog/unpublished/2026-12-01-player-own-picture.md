---
type: added
impact: minor
audience: user
ref: CR-052
---

Players can add, change or remove their own profile picture on their profile page, which now uses
the whole width of the screen. The picture is no longer taken from the player's Google account —
players who had their Google photo before see their initial until they add a picture.

## Dev notes

- back/: run `npm run db:migrate` — migration 058 clears the Google photo links saved in `players.photoUrl`.
- back/: `PUT /api/v1/player/me/photo` (multipart `photo`, JPG/PNG/WebP ≤ 5 MB, saved as a 512 px square JPEG without EXIF) and `DELETE /api/v1/player/me/photo`; files in `public/uploads/admin/player-photos/{playerId}/`. Google sign-in no longer reads the `picture` claim; `photoUrl` is returned as a signed link.
- web-app/, front/: player pictures render through `getImageUrl()`.
- app/: Me tab loads the picture from `EXPO_PUBLIC_API_URL` (JS only, no new build needed).
