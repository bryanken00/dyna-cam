# BUG-014 · Saving Account Settings deletes your phone number — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Account Settings: load the profile with `GET /auth/me` (`getMeApi`) and fill the form from it
- [ ] `PUT /auth/me`: leave `phone` / `imageUrl` unchanged when the field is absent (only `""`/`null` clears)
- [ ] After saving, merge the reply into `userData` so `roleName` / `companyName` stay
- [ ] API test: a PUT without `phone` keeps the stored phone

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] Users → Edit still saves and clears a phone on purpose

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-014`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
