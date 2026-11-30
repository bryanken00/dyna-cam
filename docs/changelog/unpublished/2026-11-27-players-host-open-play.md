---
type: added
impact: minor
audience: user
ref: PLAN-009
---

Players can host their own Open Play. Book a court for 3 hours or more, then choose Host Open Play
(on the Open Play page or the Play tab), pick the booking, and say who it's for, how many can join
and the fee. Other players ask to join from the session's page. The host gets an email and a
notification for each request, then confirms or declines it. The player hears back the same way,
and their place is held only once the host confirms. There's no checkout: if there's a fee, players
pay the host at the court, and the app never collects it. The host sees who's in by name, can edit
the session, take a player off the list or cancel it, and keeps the court booking either way.

Players now have notifications in the app: a bell at the top of every page shows join requests,
answers from hosts, and cancelled sessions. Opening a notification takes you to its session. If the booking is cancelled, the session is cancelled too and everyone who joined gets an
email. In Admin → Open Play, staff see "Hosted by …" on these sessions and can cancel them, but
can't edit them.

## Dev notes

- back/: migration `054_player_hosted_open_play.sql` adds `play_sessions.hostPlayerId` and the
  `play_session_bookings` table. Migration `055_hosted_play_requests_notifications.sql` adds the
  `Requested` and `Declined` spot statuses and the `player_notifications` table. Run
  `npm run db:migrate`.
- back/: joining a hosted session creates a `Requested` spot. It doesn't count toward the cap
  until the host confirms it (`…/signups/:signupCode/confirm`, which checks the cap) or declines
  it (`…/decline`). Emails: `JoinRequest` goes to the host and `Declined` to the player
  (`utils/openPlayEmails.js`). In-app notices are written by `utils/playerNotifications.js`; the
  routes are `GET /api/v1/player/notifications` and `POST /api/v1/player/notifications/read`.
- back/: new player routes under `/api/v1/player/play/`: `hostable-bookings`, `hosted` (POST and
  GET), `hosted/:playToken` (GET and PUT), `hosted/:playToken/cancel` and
  `hosted/:playToken/signups/:signupCode/remove|confirm|decline`. The rules live in `utils/hostedPlay.js`. A hosted
  session writes no court block, because the booking already holds the court. A booking that hosts
  a session can't be moved, and cancelling it cancels the session.
- back/: the public session reply now includes `host` (first name) and `payToHost`. Admin session
  rows include `hosted` and `hostName`. Admin `PUT` on a hosted session returns 409.
- back/tests: the test environment now blanks `PLAYER_APP_URL`, so a developer's `.env` can't
  change link checks. New test file: `tests/hosted-open-play.test.js`.
- web-app/: new page `/open-play/host`. The session page shows the host panel (with the requests)
  to the host, and the Play tab has a "You're hosting" section. The bell is
  `components/player/NotificationBell.jsx`; it checks for new notices every minute.
- front/: Admin's spots sheet labels the new statuses "Waiting for host" and "Host declined".
- BUG-022 (fixed before release): a player-hosted session with a fee is listed in Open Play even at a venue that doesn't take online payment (its fee is paid to the host), as its own page already allowed.
