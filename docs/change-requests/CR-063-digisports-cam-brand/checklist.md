# CR-063 · New logo, navy and red theme, and the name DiGiSports Cam — Checklist

> Request: [request.md](request.md)

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Open questions answered (the website uses the logo itself; a designer's square icon stays optional)

## Build

- [x] The supplied logo kept as the source (`front/scripts/brand/digisports-cam-supplied.png`)
- [x] `front/scripts/brand-icons.mjs` rewritten: logo PNGs (light, on-dark) from the source; the camera mark (SVG + PNG icons, maskable, `brand/app.ico` for Windows)
- [x] Old DGPlay files removed (`scripts/brand/dgplay*.mjs`, `public/brand/logo*.svg`, `mark.svg`)
- [x] `BrandLogo` component; `DGMark` draws the camera mark; `Wordmark` retired
- [x] Logo placed: sign-in, sidebar (mark when collapsed), public header, landing (top bar + footer), TV board, splash
- [x] Theme tokens in `index.css` (light + dark) moved to navy and red; brand-ball uses adjusted
- [x] `index.html` + `site.webmanifest`: name, theme colours, icons
- [x] Name: `VITE_APP_NAME` default + env files, visible "DGSports" strings in `front/src`
- [x] Name in `back/` (mail `APP_NAME` default, Drive messages and new court folders, Discord username; back-office and vendor wording kept)
- [x] Installer: `MUI_ICON`/`MUI_UNICON` + shortcut icon, display names (product, shortcuts, Apps list, service display names); IDs, folder, firewall rules, IP task and registry key unchanged; `renameProduct()` on upgrade
- [x] Revision 2026-12-05: light by default and everyone switched to light — `themeStore` default `mode: "light"`, saved under a new name `<VITE_STORE_KEY>-theme` (the old `-ui-theme` is removed on load); `index.html` pre-paint reads the new name, light when unset; one light `theme-color`
- [x] Revision 2026-12-05: website icons are the supplied logo — favicon-32/64, apple-touch, PWA and maskable icons from the logo on a white tile; SVG favicon, mask icon, `mark*.svg` and `DGMark` removed; collapsed sidebar and landing footer use `BrandLogo`
- [x] Docs: `ui-design-system.md` + frontend skill brand notes, `CLAUDE.md` name line, installer README

## Acceptance

- [x] New logo on sign-in, sidebar, public pages, landing, TV board; readable in dark mode (sign-in, landing and gallery checked in a browser, light + dark)
- [x] New logo in the browser tab and home-screen shortcut
- [x] Navy and red in light and dark; no lime or old blue left
- [x] Tab title and emails say DiGiSports Cam
- [x] Player link and Admin open light on a dark-mode device, also with an old saved Dark; a Dark picked after the update is kept (checked in a dark-mode browser)
- [ ] Installer, shortcuts and Apps list show the new icon and name; upgrade over DGSports keeps settings (needs a try on a Windows PC)

## Wrap-up

- [x] `cd back && npm run lint` passes
- [x] `cd front && npm run lint && npm run build` passes
- [x] Installer builds (`installer/windows/build.sh`); both .exe files carry every icon size
- [x] `cd back && npm test` passes (664) and `node --test "installer/windows/test/*.test.mjs"` (27, incl. the rename on upgrade)
- [x] Changelog entry added (`ref: CR-063`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
