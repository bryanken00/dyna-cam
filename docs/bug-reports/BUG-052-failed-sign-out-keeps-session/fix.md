# BUG-052 · A failed sign-out leaves the session alive in the browser — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Reproduced: a tab without a CSRF token, with the CSRF re-fetch refused (429), signed out locally while the cookie and session stayed (PLAN-011 browser run, 2026-12-03)
- [x] Root cause confirmed in the code and written in bug.md

## Fix

- [x] ~~`back/`: logout without a CSRF token, with an `Origin` check~~ — dropped: `validateOrigin` is unused and depends on origin settings production may not have. The CSRF re-fetch works again with BUG-051 fixed, and a failure is now shown instead of hidden
- [x] `front/`: when logout fails (network, 5xx, 429, a refused CSRF retry), keep the person signed in and say "Couldn't sign out — check your connection and try again" — Admin and back office. The API answers 200 for no session, so any failure means the session is alive
- [x] `web-app/`: the player's sign-out does the same; a 401 counts as already signed out (`useSignOutPlayer`, message in `hooks/useConfirmSignOut.js`)
- [x] Fix [BUG-051](../BUG-051-sign-in-limit-counts-successes/bug.md) first or together (it makes the CSRF re-fetch fail)
- [x] ~~API test for an `Origin`-checked logout~~ — not needed, the server is unchanged; checked in the browser instead (below)

## Check nothing else broke

- [x] Sign-out in one tab still signs the other tabs out (CR-056 two-tab check): browser 2026-12-03, tab B's Logout → tab A at `/admin`
- [x] Signing out with an expired or already-revoked session still ends the local session (BUG-011): the API's logout answers 200 for those, so `onSuccess` runs
- [x] Login, refresh and change password still require the CSRF token (no server change)

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes (with BUG-051)
- [x] `cd front && npm run lint && npm run build` passes (9 older warnings)
- [x] `cd web-app && npm run lint && npm run build` passes
- [x] The steps in bug.md no longer reproduce: browser 2026-12-03, a tab without a CSRF token signs out on the server; a cut-off logout (Admin and player app) keeps the session and says so
- [x] Changelog: CR-056 is still unpublished, so its entry's Dev notes got BUG-052 (`2026-12-03-account-security.md`)
- [x] `bug.md` status set to `Fixed`, Resolution filled
