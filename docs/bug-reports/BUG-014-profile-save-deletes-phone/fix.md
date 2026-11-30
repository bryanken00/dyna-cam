# BUG-014 · Saving Account Settings deletes your phone number — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [x] Account Settings: load the profile with `GET /auth/me` (`getMeApi`) and fill the form from it
- [x] `PUT /auth/me`: leave `phone` / `imageUrl` unchanged when the field is absent (only `""`/`null` clears)
- [x] After saving, merge the reply into `userData` so `roleName` / `companyName` stay
- [x] API test: a PUT without `phone` keeps the stored phone

## Check nothing else broke

- [x] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [x] Users → Edit still saves and clears a phone on purpose

## Reopened 2026-11-30 (QA round 2)

- [ ] Merge only the profile fields (phone, role, company) from `/auth/me`, never `mustChangePassword`; invalidate `["account","me"]` when the password changes
- [ ] `ProfileSection.jsx`: first / last name `max(50)` like `auth.validator.js`
- [ ] Lint / tests / build pass again; `bug.md` back to `Fixed` with the Resolution updated

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes
- [x] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [x] Changelog entry added (`type: fixed`, `ref: BUG-014`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
