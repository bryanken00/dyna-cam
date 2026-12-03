# CR-052 · Players' own profile picture, full-width profile page

> **Status:** Done · **Requested:** 2026-12-01 · **Requested by:** bryanken00 (DGSports) · **Size:** M
> **Checklist:** [checklist.md](checklist.md) · **Plan:** — · **Related:** PLAN-006 (player Google sign-in), PLAN-009 (player app)

## Requested change

- The profile page ("Complete your profile" / "Your profile") uses the whole width of the screen
  instead of a narrow card on the left.
- Players can add, change and remove their own profile picture on that page.
- The picture never comes from Google any more.

## Today

- On the first sign-in the profile form is a narrow column at the left of a wide page; later it
  sits beside the sport card.
- The picture next to the player's email is their Google account photo. It is copied from Google
  at every sign-in and can't be changed in the app.

## Why

Players should choose the picture venues and other players see, and it shouldn't depend on their
Google account. The narrow form left most of the screen empty.

## Scope

**In**

- Player app (`web-app/`): the profile page fills the width; a picture section with Upload /
  Change and Remove; the picture shown in the sidebar, account menu and Settings is the player's
  own.
- API: upload and remove a player's own picture; sign-in stops copying Google's photo; the
  Google photos already saved are cleared.
- Mobile app's Me tab and the main client's player pages show the new picture correctly (it is now
  a private signed link).

**Out**

- Changing the picture from the mobile app (it only shows it for now).
- Cropping or editing the picture before upload (the server makes a square copy).

## Acceptance criteria

- The profile page fills the width of the screen on a computer and still fits a phone.
- A player can pick a JPG, PNG or WebP picture up to 5 MB; it shows right away on the profile, the
  sidebar and the account menu.
- A player can remove the picture; their initial shows instead.
- Signing in with Google never sets or changes the picture.
- Players who had a Google photo before see their initial until they upload their own.

## Impact

| Area | Detail |
| --- | --- |
| Screens | web-app: Profile, Settings, sidebar, account menu. front: player Profile + account menu (display only). app: Me tab (display only). |
| Data | Migration 058 clears the Google photo links in `players.photoUrl`; the column now holds an uploaded file's stored path. No new column. |
| Build / rollout | API + web deploy. The app change is JS only (no new native module or permission). |
| Permissions | None — a signed-in player changes only their own picture. |
| Existing users | Players lose their Google photo until they upload one (initial shown). Minor, not breaking. |
| Size | M — a new upload route with image processing, tests, and a page redesign. |

## Open questions

- [x] Where the files live — `uploads/admin/player-photos/{playerId}/`, built by the server only.

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-01 | Asked directly |

## Revisions

- 2026-12-03 — closed in PLAN-011 housekeeping: shipped and in use; the manual checks left open below weren't recorded. The app's `expo export` check wasn't re-run (it was blocked by a missing `expo-video`, which is now installed).
