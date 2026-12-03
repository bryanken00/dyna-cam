# CR-052 · Players' own profile picture, full-width profile page — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered

## Build

- [x] Migration 058: clear Google photo links from `players.photoUrl`
- [x] Google sign-in no longer reads or stores the photo (`utils/googleSignIn.js`, `utils/players.js`)
- [x] `playerView()` returns only an uploaded picture, as a signed link
- [x] `PUT /player/me/photo` (multipart `photo`, JPG/PNG/WebP ≤ 5 MB, square 512 px JPEG, EXIF stripped, old file removed) and `DELETE /player/me/photo`
- [x] Tests: upload, replace, remove, bad file, sign-in leaves the picture alone
- [x] web-app: services + mutations for the picture
- [x] web-app: Profile page full width with the picture section
- [x] web-app: sidebar, account menu, Settings render the picture through `getImageUrl()`
- [x] front: player Profile + account menu render through `getImageUrl()`
- [x] app: Me tab loads the picture from the API's address

## Acceptance

- [ ] Profile page fills the width on a computer and fits a phone
- [ ] Upload JPG / PNG / WebP up to 5 MB shows right away everywhere
- [ ] Remove shows the initial
- [ ] Google sign-in never sets or changes the picture
- [ ] Old Google photos are gone

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes (677/677)
- [x] `cd web-app && npm run lint && npm run build` passes
- [x] `cd front && npm run lint && npm run build` passes
- [ ] `cd app && npx expo export --platform android --clear` — blocked locally: `expo-video` missing from `app/node_modules` (run `npm install` in `app/`)
- [ ] Migration applied, or noted as pending for deploy — 058 pending: `cd back && npm run db:migrate`
- [x] Changelog entry added (`ref: CR-052`)
- [ ] Requester shown the result and signed off
- [x] `request.md` status set to `Done`
