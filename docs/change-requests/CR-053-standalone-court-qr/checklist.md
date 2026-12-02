# CR-053 · Standalone edition — Checklist

> Request: [request.md](request.md) · Branch: `standalone`

## Before starting

- [x] Approved (see request.md → Approval)
- [x] Branch `standalone` created from `main` (b4fb040)

## Build

- [x] API: `POST /public/courts/:qrToken/games` back (startGameSchema, start limiter, free game, 5 saves, `startedByPlayer`)
- [x] API: `GET /public/courts/:qrToken` without booking fields; `busy` / `busyUntil` / `cameraReady`
- [x] API tests: start a game from the QR (free, 5 saves, Player (QR)), busy court 409, camera offline 503, bad code 404
- [x] Front: sidebar = Dashboard, Venues, DGSports › Sessions
- [x] Front: court QR sign section, court list Print QR sign / Copy player link, printable court sign route
- [x] Front: Start a game page at `/court/:qrToken`
- [x] Front: Venue page without booking sections (and no Clip price field in the venue form)
- [x] Front: Dashboard without cash / unpaid cards
- [x] Front: Sessions without payment column / filter / Bookings button / payment row
- [x] Front: booking & player routes removed; home page describes the QR flow
- [x] Front (revision): Sessions → New game drawer back (court, game time, player, max saves; no Free game box), createSessionApi / useCreateSession, header + empty-state buttons, Pair a device after create

- [x] Back (revision): back office routes unmounted; `db:setup` / `db:data` make the company, Owner and box enroll key from `back/.env` (no super admin); `.env.example`
- [x] Back tests (revision): setup tests for the standalone seed; enrolment tests without the back office; `/backoffice` 404; back-office tests removed
- [x] Front (revision): `/backoffice` route removed
- [x] Docs (revision): standalone-local-setup.md, CLAUDE.md note

- [x] Back (revision 4): setup makes the one venue; key file `back/.box-enroll-key` instead of `BOX_ENROLL_KEY`; `/pair/enroll` without `venueId` → the company's only venue (several → refused, none → 409)
- [x] Edge (revision 4): `ENROLL_KEY` / `VENUE_ID` optional — key read from `../back/.box-enroll-key`, no venue sent
- [x] Front (revision 4): Venues opens the only venue; no Add venue / Delete venue
- [x] Tests + docs (revision 4)

- [x] Dev (revision 5): `.env.standalone` per part (git-ignored); `edge/` honours `DOTENV_CONFIG_PATH`; root `npm run dev` starts back + front + edge on them

- [x] Front (revision 6): Start a game page without the game-time preset buttons; hint says the game ends automatically when its time is up
- [x] Front (revision 7): Start a game page — Name and Phone number removed, Email required; no top bar (`PublicLayout header={false}`)
- [x] Back (revision 7): `POST /public/courts/:qrToken/games` requires a valid `email`; tests updated (664/664)
- [x] Revision 10: Sessions without pairing — no Pair a device row action, devices count, detail devices section or pair-after-New-game; copy updated
- [x] Revision 9: game time 5 min – 12 h on the court QR and New game; Add time up to 12 h in all (API + front + tests, 664/664)
- [x] Revision 8: QR games allow 15 saves (`PLAYER_MAX_CAPTURES`); New game's Maximum saves defaults to 15; QR sign / landing copy; tests updated (664/664)

## Acceptance

- [ ] Sidebar shows only the three modules
- [ ] QR sign prints and scans to Start a game
- [ ] Start game records, opens the game page; Free, 15 saves, ends on time
- [ ] Busy court says until when and starts nothing
- [ ] Issue new code retires the old sign
- [ ] Sessions shows Player (QR), no payment column / filter
- [ ] New game in Sessions records at once, Free; busy court refused
- [ ] Venue page has no booking sections; Dashboard no cash cards
- [ ] `/book`, `/me/games`, `/booking/...` go home
- [ ] `/backoffice` goes home; fresh `db:setup` → Owner signs in, box enrols with no `ENROLL_KEY` / `VENUE_ID`
- [ ] Admin → Venues opens the venue's courts directly; no Add venue

## Wrap-up

- [x] `cd back && npm run lint && npm test` passes (679/679, 0 lint errors)
- [x] `cd front && npm run lint && npm run build` passes (0 lint errors)
- [x] Changelog entry added on this branch (`ref: CR-053`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
