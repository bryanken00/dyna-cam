# BUG-052 · A failed sign-out leaves the session alive in the browser

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-12-03 · **Reported by:** PLAN-011 acceptance run (browser checks)
> **Fix checklist:** [fix.md](fix.md)

## Summary

When a staff member clicks Logout and the call to the server fails, the page shows them signed out. But the session's
7-day refresh cookie stays in the browser and is never revoked. Before CR-056 the page deleted
the refresh token itself, so a local sign-out was enough. Since CR-056 the token is an HttpOnly
cookie the page can't remove, and only the server's logout clears it. On a shared venue computer
the next person could resume the session, for example from the browser's console, until the
cookie expires.

This was found in CR-056's own acceptance run. CR-056 hasn't shipped yet, so no user has seen it.

## Where

- **Page / screen / endpoint:**
  - Admin → account menu → Logout · `POST /api/v1/admin/auth/logout`
  - Back office → Sign out · `POST /api/v1/backoffice/auth/logout`, which signs out the same way
- **Account / role:** any staff account or super admin.
- **Environment:** local, 2026-12-03, Chrome. Any environment.

## Steps to reproduce

1. Sign in to Admin in tab A, then open Admin in tab B. Tab B has no CSRF token in sessionStorage
   (sessionStorage is per tab), as after a browser restart.
2. Make the CSRF token fetch fail, either by using up the sign-in limit
   ([BUG-051](../BUG-051-sign-in-limit-counts-successes/bug.md)) or by going offline.
3. Click Logout in tab B.

## Expected

The server revokes the session and clears the cookie. If it can't be reached, the person is told
the sign-out didn't finish and can try again.

## Actual

- The logout is sent with no CSRF header and gets 403 `CSRF_VALIDATION_FAILED`.
- The CSRF re-fetch gets 429, so the retry never happens.
- The page signs out locally and shows the sign-in page. The `dgs_staff_refresh` cookie stays, and
  its session is still live on the server (seen in the PLAN-011 browser run; a later logout with the
  same cookie revoked it).

## Root cause

- [front/src/services/requests/admin/auth.js:41-56](../../../front/src/services/requests/admin/auth.js#L41-L56):
  `useLogoutAdminAuth` resets the store in `onSettled`, whether or not the server call worked
  (BUG-011: "a failed call still signs the user out here"). That was safe while the refresh token
  lived in the page. Since CR-056 it isn't.
- [front/src/services/requests/backoffice/auth.js:54-59](../../../front/src/services/requests/backoffice/auth.js#L54-L59):
  the back office does the same.
- The logout route needs a CSRF token
  ([auth.controller.js:447-448](../../../back/server/src/controllers/v1/auth/auth.controller.js#L447-L448),
  `csrfProtection`). A tab without one depends on the re-fetch in
  [front/src/services/api/axios.js:84-112](../../../front/src/services/api/axios.js#L84-L112). That
  fetch goes through `/csrf-token`, which sits behind `authLimiter`, so BUG-051 makes it fail.

The player app's sign-out (`/api/v1/player/session/logout`) needs no CSRF token. It fails only when
the network does, but it also signs out locally on failure (`web-app/src/services/api/public/player.js:103`).

## Resolution

Fixed 2026-12-03:
- **Sign-out finishes only when the server confirms it.** Admin (`front/src/services/requests/admin/auth.js`), the back office (`…/backoffice/auth.js`) and the player app (`web-app/src/services/requests/public/player.js`) end the local session only after the server's logout succeeds. The server answers 200 even for an expired or missing session.
- **A failed call keeps you signed in.** It shows "Couldn't sign out — check your connection and try again". The player app also treats a 401 as already signed out.
- **Logout keeps its CSRF check.** The planned move to an `Origin` check was dropped: `validateOrigin` isn't used anywhere and needs origin settings production may not have. A tab without a token re-fetches it, and that works again now that BUG-051 is fixed.
- **Live check:**
  - A second tab's Logout (403 → token → 200) cleared the cookie, and the first tab followed.
  - With the logout request cut off, Admin and the player app both stayed signed in, showed the message and kept the cookie.
  - The retry then signed out and cleared it.
