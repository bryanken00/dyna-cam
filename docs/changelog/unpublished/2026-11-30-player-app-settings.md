---
type: changed
impact: minor
audience: user
ref: PLAN-009
---

The player app has a new Settings page, with your profile, the theme (tap it to switch between Auto, Light and Dark) and
Sign out. Settings replaces Profile in the sidebar and in the phone's bottom tab bar. On a
computer, the bottom of the sidebar now shows your photo, name and email, and opens a menu with
Profile, Settings and Sign out. Sign out now asks before it signs you out. When you're not signed
in, that corner shows a short card with a Sign in with Google button. Play and Profile now open
on the blue court banner with the sign-in button, a list of what signing in gives you, and a
link to browse courts first. Play, Clubs, Settings and Profile now use the full width beside the
sidebar, like the Discover pages, with their lists two to a row on large screens. A light outline
button on the blue banner no longer has white, unreadable text. On phones, no page runs off the
right edge any more (Clubs and Tournaments did). Discover's four tabs now fit across the screen
instead of scrolling sideways. Every other page fills the width too: an Open Play session,
a tournament, a club, Host Open Play and a team invite show their details on the left and what you
can do (join, register, host) on the right on a computer, right after the details on a phone.

## Dev notes

- web-app/: new page `pages/Public/Settings` at `/me/settings`.
- web-app/: new `components/player/SignInPrompt.jsx`, used by the signed-out Play and Profile
  pages.
- web-app/: new `hooks/useConfirmSignOut.js`, shared by the sidebar, the phone account menu and
  Settings.
- web-app/: `components/ThemeToggle.jsx` is removed. The theme is now set only in Settings.
- web-app/ and front/: the `outline` variant in `components/ui/button.jsx` now sets
  `text-foreground`. Before, it inherited its parent's text colour, so on the blue court banner it
  showed white text on its light background. Buttons that set their own colour (`btn-on-court`,
  an inline `color`, a `text-*` class) still win.
- back/: a Google sign-in may now return to `/me/settings` (`utils/googleSignIn.js`
  `RETURN_ROOTS`). Test: `tests/player-app-url.test.js`.
- front/ has no `/me/settings` page. Like the player app's other new pages, it works once
  `PLAYER_APP_URL` points at the player app.
