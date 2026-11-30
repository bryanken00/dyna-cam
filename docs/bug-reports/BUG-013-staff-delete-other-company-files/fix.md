# BUG-013 · Any staff account can delete another company's uploaded files — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Reproduced with the steps in bug.md
- [x] Root cause confirmed (not a hypothesis) and written in bug.md

## Fix

- [ ] Record each upload's company (a company-prefixed folder or an `uploads` owner row) when it's stored
- [ ] `canAccessUpload()`: allow only the caller's company's files (and their own per-user files)
- [ ] `DELETE /upload/file`: require a write permission for the module the file belongs to
- [ ] API tests: another company's file → 404 on delete and on save

## Check nothing else broke

- [ ] Searched for the same pattern elsewhere; other hits fixed or logged as their own bug
- [ ] Uploading and replacing your own venue logo, avatar and signature still work

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-013`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
