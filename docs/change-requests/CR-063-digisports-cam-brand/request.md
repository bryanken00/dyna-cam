# CR-063 · New logo, navy and red theme, and the name DiGiSports Cam

> **Status:** In progress · **Requested:** 2026-12-05 · **Requested by:** bryanken00, for his boss · **Size:** M
> **Checklist:** [checklist.md](checklist.md) · **Plan:** — · **Related:** [CR-036](../CR-036-dgsports-rebrand/request.md) (the DGPlay logo and blue/lime theme this replaces), [CR-053](../CR-053-standalone-court-qr/request.md) (standalone edition), PLAN-011 (Windows installer)

## Revisions

- 2026-12-05 — bryanken00: *"also the frontend always on light mode on player link"*, then
  *"by default is light mode the frontend"*. The website starts in **light mode** for everyone
  — players opening a court link on a phone in dark mode too — instead of following the device's
  dark setting. Then *"make them force switch to light mode. update store name"*: everyone is
  switched to Light once, even if they had picked Dark — the theme is saved under a new name, so
  earlier choices are dropped. The theme button stays (Light → Dark → Auto) for anyone who wants
  Dark again.
- 2026-12-05 — bryanken00 (screenshot of the browser tab with the camera mark): *"update the
  website logo to what I send earlier"*. The website uses the supplied logo itself everywhere: the
  browser tab, the phone home-screen icon and the collapsed Admin menu show the whole logo (on a
  white tile for icons) instead of the drawn camera mark. The Windows installer keeps the camera
  icon (a whole logo can't be read at Windows icon sizes) unless asked otherwise.

## Requested change

The boss supplied a new logo: **DiGiSports Cam** — "DiGi" in navy, "Sports" in red with a
play button in the "o", a "cam" tag and a navy camera outline with a red swirl. Use it as the
product's logo everywhere in the standalone edition, change the website's colours to match it
(navy and red), and call the product **DiGiSports Cam** instead of DGSports. The Windows
installer gets the new icon and name too.

## Today

The website shows the DGPlay logo (a D and a G around a lime pickleball) next to the
"DGSports" wordmark, in a blue-and-lime theme. Tab icons, the home-screen icon and the opening
splash use the same logo. The Windows installer and its shortcuts use the plain Windows icon
and are called "DGSports Standalone".

## Why

The company's new brand. Venues and players should see the same logo on the website, the
installer and printed material.

## Scope

**In**

- The supplied logo on the sign-in page, the Admin sidebar, the public pages' header, the
  landing page, the TV court board and the opening splash — full colour on light, white and
  red on dark and on the navy band.
- A small camera mark drawn from the logo (camera, red lens ring, play button) for the Windows
  installer and its shortcuts; the website's icons are the logo itself (revision 2026-12-05).
- Navy and red theme in light and dark mode: navy buttons and bands, red accents and
  highlights.
- Light mode as the default (revision 2026-12-05).
- The name DiGiSports Cam on the pages, browser tab, emails, Google Drive messages, the
  installer, its shortcuts, Windows' Apps list and the services' display names.

**Out**

- Code names, folders, the install folder (`C:\DGSports`), the Windows service IDs, the
  database name and the uninstall registry key — changing them would break upgrades of
  existing installs.
- Google Drive folders already made for a court keep their old name (only new ones get the new
  name).
- The player app (`web-app/`) and the mobile app (`app/`) — not part of the standalone edition.
- The recorder box's video watermark.

## Acceptance criteria

- The sign-in page, sidebar, public pages, landing page and TV board show the new logo; in dark
  mode it shows white and red and stays readable.
- The browser tab and a phone's home-screen shortcut show the new logo.
- Buttons, links, highlights and bands are navy and red in both light and dark mode; nothing
  lime or the old blue is left.
- The browser tab title and emails say DiGiSports Cam.
- A player link (court QR, game page, clip) and Admin open in light mode even on a device set
  to dark, and even if Dark was picked before this update; picking Dark again with the theme
  button still works and is remembered.
- The Windows installer's .exe, its pages, the desktop and Start menu shortcuts and Windows'
  Apps list show the new icon and the name DiGiSports Cam; installing over an existing
  DGSports install still upgrades it and keeps its settings.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Every page through the theme tokens; logo on sign-in, sidebar, public header, landing, TV board, splash |
| Data | None — no migration |
| Build / rollout | A new website build and a new Windows installer; no recorder-box update |
| Permissions | None |
| Existing users | Looks different and has a new name; nothing works differently. Upgrades keep the same folder and services |
| Size | M — generated logo/icon files, theme tokens, name strings in front, back and the installer |

## Open questions

- [x] ~~Camera mark for small sizes~~ — the owner chose the logo itself for the website
  (2026-12-05). Still open: an official square icon from the designer would read better in a
  browser tab and could replace the installer's camera icon.

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-05 | Asked directly; rename and installer icon confirmed |
