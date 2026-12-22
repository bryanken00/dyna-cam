# DGSports

> **Branch `standalone` — the standalone edition (CR-053).** Deploy only `back/` and `front/`.
> Admin shows only Dashboard, Venues and DGSports › Sessions; there is no booking and no payment.
> Each court has a printable QR sign again (`/court/:qrToken` → Start a game, CR-027 behaviour:
> free, 15 saves, email required, `POST /public/courts/:qrToken/games`). Staff can also start a game from Sessions → New
> game (`POST /admin/sessions`, always free; up to 12 h; no Pair a device in Sessions). Booking, payment, Open Play, tournament,
> club and player APIs stay in the code but nothing in `front/` reaches them, so `main` can still be
> merged in. **No back office:** `/backoffice` and `/api/v1/backoffice/*` aren't routed; `npm run db:setup`
> makes the one company, its Owner and its **one venue** (`COMPANY_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD`,
> `VENUE_NAME`; only when missing) and the box enroll key in the private file `back/.box-enroll-key`
> (`scripts/_seed-standalone.js`; `db:data` re-applies it) — no super admin. **No `ENROLL_KEY` / `VENUE_ID`
> in `edge/.env`:** the box reads `../back/.box-enroll-key`, and `/pair/enroll` without `venueId` takes the
> company's only venue (several → refused, none → 409 `NO_VENUE`). Admin → Venues opens that venue; no
> Add / Delete venue. Install: `back/` + `front/` + `edge/` on one venue machine, the box on the local API
> over plain http (allowed because it's the same machine) — [docs/standalone-local-setup.md](docs/standalone-local-setup.md).
> **Dev:** `npm run dev` at the repo root (`scripts/dev-standalone.mjs`) runs back + front + edge on each part's
> git-ignored `.env.standalone` (back/edge via `DOTENV_CONFIG_PATH`, front via `vite --mode standalone`); committed
> templates: `<part>/.env.example.standalone`. `./run-mac.sh` does the same (back + front + edge by default) and also updates the LAN IP in those files; `run.sh` (Windows) still uses `.env`.
> Everything below describes `main`; where it talks about booking, the player app or the
> court QR being gone, this edition differs.
> **Watermark (CR-066):** main's CR-065 video watermark (`platform_settings`, `utils/watermark.js`, the
> box encodes game videos with the logo when it has a hardware encoder) is set in **Admin → Watermark**
> (`/api/v1/admin/watermark`, Venues permission; up to two logos, each in its own corner), not the back office; `db:setup` starts it once with the
> DiGiSports Cam logo (`back/scripts/assets/watermark-logo.png`), on. A box with only `libx264` needs
> `WATERMARK_SOFTWARE=true` in `edge/.env.standalone`.
> **Name (CR-063):** this edition is **DiGiSports Cam** (navy + red logo, `front/scripts/brand-icons.mjs`);
> code names, the install folder, service IDs and the database keep DGSports.
> **Windows installer (PLAN-011):** `installer/windows/build.sh` (macOS, `brew install makensis`) builds
> `DiGiSports-Cam-Setup-<version>.exe` (icon `front/public/brand/app.ico`): node.exe + ffmpeg + `back/` (with the website in `back/web`,
> served by the API when `WEB_DIST` is set) + `edge/`, as WinSW services; `COOKIE_SECURE=false` lets
> production run over plain HTTP. MySQL is installed separately. Code signing (optional): `sign.sh` + jsign
> from the git-ignored `installer/windows/sign.env` (template `sign.env.example`); unsigned without it. See `installer/windows/README.md`.

The product was called **Dyna Cam** until CR-036 (2026-11-24); the repository, folders and code
names (`DynaCam/`, `dynaCam.js`, `dyna-cam-api`) keep the old name, and the recorder box is still
branded Dyna Cam until its own rebuild. PLAN-009 made the mobile app the **DGSports app** — a
player app (Google sign-in, booking, open plays, communities) plus the courtside session device,
chosen on first launch (its store IDs stay `com.dgsi.dynacam` so existing installs update).

A court-camera service for pickleball venues, built on this repo's admin platform. Players book a
court (signed in with Google, PLAN-006), then start recording from their booking's page — "I'm at the
court — start recording" (CR-045: no court QR, no booking code for players) — then watch it live, save their best rallies, and get the
whole game on their phone (CR-027; the old 60-second clips and court buttons are gone — clips saved
before only expire). Videos never live in the cloud (CR-040): the venue's recorder box keeps each
game's video and sends it straight to the court's **Google Drive**, and players get it only as a
Drive link. Staff run venues, courts, cameras, games and payments from the web Admin portal and the mobile
staff app. The roadmap is [PLAN-001](docs/plans/PLAN-001-court-replay-cameras/plan.md).

The platform is **multi-company SaaS** (PLAN-008). DGSports onboards client **companies** in the
**back office** (`/backoffice/*` in the client, `/api/v1/backoffice/*` in the API; super admins in
`platform_admins`, their own token audience; Super admins, Activity and Settings pages — CR-065: Settings holds DGSports' video watermark in `platform_settings` (`utils/watermark.js`), which recorder boxes burn into game videos and saves with a hardware encoder (else they copy without it); every back-office
action goes to `platform_audit_trail` via `utils/platformAudit.js`, and company actions also into
that company's `audit_trail` as actor `dgsports`, shown "DGSports"). Each company's staff use the **Admin** portal
(`/admin/*`, `/api/v1/admin/*`) to manage users, roles, permissions, settings and resources —
**company-wide and only their own company**: every Admin query is scoped to
`req.user.companyId` (`utils/companyScope.js`; `companyId` on venues, users, roles, settings and
audit_trail, everything else through its venue), and another company's record is a 404. Each
company has an **Owner** (created when the company is onboarded in the back office,
`utils/companies.js`; `npm run db:setup` creates no company or Owner — only the first super admin) that holds every permission and is never listed, editable or assignable in
Users or Roles; everyone else gets access through roles and per-user overrides. A suspended
company's staff can't sign in. Players, recorder boxes and the `/book` directory work across
companies. Super admins: the first — the **only** account `npm run db:setup`
creates — comes from `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` (both required until one exists;
the installer's own password, so no forced change at first sign-in — super admins added in the back
office get a temporary one); re-running setup also grants every
company's Owner role any new permission (`scripts/_owner-permissions.js`). `npm run db:data` keeps
the super admins and builds 15 demo companies with 28 venues, each company with its Owner
(Smash Point Group, slug `default`, has the demo staff; 13 come from `scripts/_demo-venues.js`).

## Repository layout

| Path              | What it is                                                            | Conventions live in                                                          |
| ----------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `front/`          | React 19 + Vite client (shadcn/ui, Tailwind v4, Zustand, React Query) | [front/CLAUDE.md](front/CLAUDE.md) → `frontend-conventions` skill             |
| `web-app/`        | React 19 + Vite **player app** (PLAN-009): Discover, booking, Play, Profile — on the same API | [web-app/CLAUDE.md](web-app/CLAUDE.md) → `frontend-conventions` skill |
| `back/`           | Node + Express API (MySQL via `mysql2`, Passport JWT, Zod) + API tests | [back/CLAUDE.md](back/CLAUDE.md) → `backend-conventions` skill                |
| `app/`            | Expo SDK 58 / React Native staff app (NativeWind, Zustand, React Query) | [app/CLAUDE.md](app/CLAUDE.md) → `mobile-conventions` skill                 |
| `edge/`           | Recorder box: Node + ffmpeg, records each court camera and cuts clips | [edge/CLAUDE.md](edge/CLAUDE.md) → `edge-conventions` skill                 |
| `docs/`           | Repo-level Markdown for every part: plans, CRs, bugs, changelog, notes | [docs/README.md](docs/README.md)                                             |
| `.claude/skills/` | Claude Code skills checked into the repo                              | [.claude/skills/](.claude/skills/)                                           |

### Skills

The convention docs are packaged as skills so they load on demand instead of costing ~22k tokens
in every session. **Load the relevant skill before writing code** — the rules in it are
**non-negotiable** unless the user says otherwise.

| Skill | Use it for |
| ----- | ---------- |
| [`frontend-conventions`](.claude/skills/frontend-conventions/SKILL.md) | Anything under `front/src` or `web-app/src` — pages, hooks, components, forms, services, stores, routes. 8 topic docs. |
| [`backend-conventions`](.claude/skills/backend-conventions/SKILL.md) | Anything under `back/server`, `back/database` or `back/tests` — controllers, routes, validators, migrations, uploads, tests. 7 topic docs. |
| [`mobile-conventions`](.claude/skills/mobile-conventions/SKILL.md) | Anything under `app/` — screens, hooks, components, sheets, services, stores, SQLite, navigation, `app.json`. 7 topic docs; start with `architecture-and-traps.md`. |
| [`edge-conventions`](.claude/skills/edge-conventions/SKILL.md) | Anything under `edge/` — the recorder box: device API client, ffmpeg recording and clip cutting, segment timing, the job queue, tests and smoke run. |
| [`new-module`](.claude/skills/new-module/SKILL.md) | A whole new CRUD module end to end: table + migration, permission row, validator, controller, routes, services, list page, form drawer, sidebar registration. Drives the frontend and backend skills in the right order. |
| [`new-mobile-module`](.claude/skills/new-mobile-module/SKILL.md) | A new list/detail screen module in `app/`: screen, state hook, form sheet, data source, route, Menu row. Runs after `new-module` when the module also needs a table and API. |
| [`plan-doc`](.claude/skills/plan-doc/SKILL.md) | **Automatic** for a fully new feature or module (also `/plan-doc`) — plan + checklist in `docs/plans/PLAN-NNN-<slug>/`. |
| [`change-request`](.claude/skills/change-request/SKILL.md) | **Automatic** for a change to something that already exists, including new features added to it (also `/change-request`) — request + checklist in `docs/change-requests/CR-NNN-<slug>/`. |
| [`bug-report`](.claude/skills/bug-report/SKILL.md) | **Automatic** when something is broken (also `/bug-report`) — root cause + fix checklist in `docs/bug-reports/BUG-NNN-<slug>/`. |
| [`changelog`](.claude/skills/changelog/SKILL.md) | **Automatic** every time a plan, CR, or bug checklist is finished (also `/changelog`) — queues an entry in `docs/changelog/unpublished/`. |
| [`publish`](.claude/skills/publish/SKILL.md) | `/publish` only — rolls the queue into a plain-language release note, bumps the version. |

## Work tracking is automatic

Every request to build, change, or fix something under `front/`, `web-app/`, `back/`, `app/` or `edge/` gets its tracking doc
**before any code is written**, without the user typing a slash command. Classify it:

| The request is… | Doc | Skill |
| --- | --- | --- |
| A **fully new** feature or module: nothing in the app does this yet, and it isn't an add-on to an existing module | Plan | `plan-doc` |
| A **change to something that exists**: an update, tweak, or removal of an existing module, page, field, or flow, **or a new feature added onto an existing one** (including follow-ups to a finished plan or CR) | Change request | `change-request` |
| Something that **should already work and doesn't**: an error, wrong data, a broken flow | Bug | `bug-report` |

- Unsure between plan and CR? Ask "does it extend something that's already there?" Yes → CR
  (link the plan/CR it extends). No → plan.
- An open (not `Done`) plan or CR that the request belongs to is **updated** (dated line under
  Revisions, new checklist items), not given a sibling doc.
- One request can produce several docs: "fix X and add Y to Users" is a BUG plus a CR.
- No doc for: questions, explanations, reviews, research, or changes that only touch `docs/`,
  `.claude/`, `README.md`, `CLAUDE.md`, or lint/tooling config.
- **When a checklist is finished** (every item ticked, status `Done` / `Fixed`), add a changelog
  entry through the `changelog` skill with `ref: PLAN-/CR-/BUG-NNN` before reporting done.

## Where new Markdown goes

- **Plans, bug reports, change requests** → their folder under [`docs/`](docs/), created through
  `/plan-doc`, `/bug-report`, `/change-request` (numbered `PLAN-`/`BUG-`/`CR-NNN-<slug>/`, each a
  write-up + a checklist), automatically per [Work tracking](#work-tracking-is-automatic).
  **Changelog entries** → `docs/changelog/unpublished/`.
- **Other cross-cutting `.md` — notes, decisions, research, runbooks** that aren't specific to the
  client, the API or the app → put it in **[`docs/`](docs/)**, not at the repo root and not
  inside `front/` / `back/` / `app/`. See [docs/README.md](docs/README.md) for what belongs there
  and the naming convention. There is one `docs/` and one `.claude/` for the whole repo; don't
  create nested ones inside a part.
- **Coding conventions** for a side live in that side's skill:
  `.claude/skills/frontend-conventions/references/`,
  `.claude/skills/backend-conventions/references/` and
  `.claude/skills/mobile-conventions/references/`. One topic per file, `kebab-case.md`; add the
  new file to the skill's routing table so it gets read.
- The repo root keeps only its map files (`README.md`, `CLAUDE.md`).

## Cross-cutting facts

- **Backend response envelope:** every endpoint replies via `res.sendSuccess()` →
  `{ success, message, data: { ... } }`. The frontend unwraps `apiData?.data?.<entity>`; the
  mobile app's `services/api/` returns the envelope and `requests/` reads `.data.<entity>`.
- **Permissions are shared front-to-back:** a page's `<ProtectedRoute module/submodule>` uses the
  same permission the backend's `checkPermission()` enforces for that route group.
- **Soft deletes everywhere:** rows are never physically deleted — set `status = 'Deleted'` and
  filter with `status != 'Deleted'`.
- **Business IDs, not numeric IDs:** APIs, URLs, and FKs use the `varchar` business ID
  (`accountId`, `roleId`, `permissionId`, …), never the internal auto-increment `id`.
- **Phone number format:** every phone is stored and sent as **`09XX XXXX XXX`** — a
  Philippine mobile number, 11 digits grouped **4-4-3** with single spaces (e.g.
  `0912 3456 789`). In the UI the placeholder/hint is the concrete example
  **`0912 3456 789`**, never the `09XX…` mask.
  - **Frontend:** use the shared helpers in `front/src/utils/phoneFormat.js` —
    `PHONE_PLACEHOLDER` for the placeholder, `zPhone` in the form's zod schema, and
    `formatPhoneOnChange` on the field's `onChange` so the spaces are typed in for the user
    (`onChange={(e) => field.onChange(formatPhoneOnChange(e.target.value))}`). Render stored
    values with `formatPhoneDisplay()`.
  - **Backend:** use `phone: optionalPhone()` from `server/src/validators/_helpers.js`. It
    accepts the grouped form, bare `09XXXXXXXXX`, and `+63`/`63`/`9…` variants, then
    **normalises to `09XX XXXX XXX` before it reaches the controller** — so the DB only ever
    holds the canonical form. Phone columns are `VARCHAR(20) NULL`; phone is optional
    everywhere, so `""`/`null`/omitted all mean "no number".
- **Uploaded files are private:** the DB stores the plain path (`/public/uploads/...`); the API
  returns a **signed, expiring link** and refuses a bare path.
  - **Backend:** wrap every upload column you return in `signUploadUrl()`; accept one with
    `optionalUploadPath()` and check `canAccessUpload()` before saving a client-sent path.
  - **Frontend:** render through `getImageUrl()` and use the link exactly as given; send it back
    unchanged when saving or deleting.
- **Temporary passwords:** an account created for someone else (a super admin added in the back office, a company Owner, a staff user)
  is inserted with `mustChangePassword = 1` and its password checked with `passwordProblem()`.
  Until the user changes it, the API returns 403 `PASSWORD_CHANGE_REQUIRED` outside `/auth/*`,
  and the frontend `<Auth>` guard keeps them on Account Settings. There is no fixed default password anywhere.
- **Protected routes use the index file's `requireAuth`** (JWT + pending-password-change guard),
  never a bare `passport.authenticate`. A user can sign in and use the API only while their
  `users` row and credential are `Active`.
- **Dyna Cam route families without a user login:** `/api/v1/device/*` (recorder boxes,
  `Authorization: Device <token>`, scoped to their venue — another venue's record is a 404);
  `/api/v1/app/*` (a phone/tablet paired to **one recording session**,
  `Authorization: App <token>`: the session, its live view and Stop; unpaired 10 min after the
  session ends); `/api/v1/pair/*` trades a single-use 6-digit key from a session's "Pair a device" for an
  app token, or (`/pair/enroll`) a box's `ENROLL_KEY` + `VENUE_ID` from its `.env` — the
  `ENROLL_KEY` is the venue's **company's** enroll key (PLAN-008 phase F: generated by a super admin
  in the back office, stored only as a SHA-256 `companies.enrollKeyHash`, accepted only for an Active
  venue of that Active company; no shared `RECORDER_ENROLL_KEY` any more) — for a box token. Recorder boxes have no page: list and revoke
  them with `npm run boxes` / `npm run boxes:revoke -- <name or id>` in `back/`; `/api/v1/public/*` is
  the player's page (the court QR / clip share token is the credential, and a short-lived code
  from the session device's QR lets a player add their own Facebook/YouTube stream — its key is
  stored encrypted and never returned; CR-025: while a game records, its page also gets the box's signed
  live link and can Save the last … via `POST /public/sessions/:shareToken/captures`; CR-045:
  nothing starts from a court QR any more — `/public/courts/:qrToken` only shows an old sign's
  notice (CR-034's code check-in and CR-027's walk-in games are gone; `startedByPlayer = 1` marks the
  walk-in games made before), and a booking checks in from its own page
  (`POST /public/bookings/:manageToken/check-in`) or by staff; CR-028: the game page also has
  the device's End game, delete a save and own-stream controls under `/public/sessions/:shareToken/…` —
  anyone holding the link can use them). CR-015: an unpaid game's videos open only once staff record its
  payment (CR-039: games no longer start unpaid — booking check-ins are free, Sessions has no New game
  any more and its API always creates a free game; older unpaid games keep this — Admin → Sessions → Record payment, Payments permission); until then the session device
  and the player's page show its pay code, and `/public/games/:payCode` (rate-limited) gives a paid
  game's link to Find a game on the device; `/api/v1/oauth/google/callback` is where Google sends staff
back after connecting a court's Google Drive (CR-001) — its encrypted, 10-minute `state` is the
credential, and the court's Drive refresh token is stored encrypted and never returned. CR-040: the
API opens each Drive upload (`/device/game-videos/:id/drive-session`) and the box sends the bytes to
Google itself; the API never stores or serves a video file, and gives game jobs only to a box that
reports `drive-direct`. The app keeps its tokens
  (the device's pairing, the player's sign-in) in `expo-secure-store`; the recorder box in
  `DATA_DIR/device.json`. The app has no staff sign-in — staff work, including payments, happens on
  the web. PLAN-009: the app signs players in through the same `/auth/google/*` with `?app=1` and a
  PKCE-style challenge, back to `<APP_SCHEME>://signed-in` (default `dgsports`); that code redeems
  only with its verifier.
- **Court booking (PLAN-003):** players reserve court time ahead; a `bookings` row reserves it and
  only **check-in** creates its game (`utils/bookingCheckIn.js`). Games, live bookings (incl.
  unexpired `Pending` holds), closures and opening hours share one overlap rule,
  `utils/courtTimeline.js` `findConflict()` — every writer locks the **court row** `FOR UPDATE`
  first (then the booking), and Start a game / New game refuse booked time. Two more
  no-login credentials: a venue's **booking link** (`venues.bookingToken`, `/book/:bookingToken`,
  API `/public/book/:bookingToken/*`; NULL = online booking off) and a booking's **own link**
  (`bookings.manageToken`, `/booking/:manageToken`, API `/public/bookings/:manageToken/*`: pay,
  check in, and until the venue's cut-off cancel / move once); CR-038: a venue's **TV court board**
  link (`venues.displayToken`, `/board/:displayToken`, API `/public/board/:displayToken`: today's
  courts with no names, codes, reasons or IDs; NULL = off); players book online any open day
  from today on, with no last date (CR-048 took back CR-043's weekly confirmation and the days-ahead
  limit — `venues.scheduleConfirmedUntil` and `venues.bookingDaysAhead` are unused); all three links come from `randomToken()`, and
  their replies name courts by a hashed key, never a business ID. CR-030: players get in through
  `/book` (every Active venue with a booking link and an Active court, from `GET /public/venues`)
  (CR-045: Find my booking is gone — `/booking` goes to My games; the booking code is staff-only,
  in Admin and on Xendit invoices). PLAN-006: **booking online needs a
  player signed in with Google** — `/api/v1/auth/google/start|callback` (no login; the encrypted
  `state` carries the return path and the ID-token nonce; the callback hands the browser a
  single-use 60-second code, never a token, at `/signed-in`) and `/api/v1/player/*`
  (`Authorization: Player <token>`, `middlewares/playerAuth.middleware.js`; tokens from
  `utils/playerTokens.js` have their own audience, so staff and player tokens never pass each
  other's check; `POST /player/session` trades the code, refresh tokens rotate). `players` is one
  row per Google account; on the first sign-in the player completes a profile (first, middle
  optional, last name, phone optional — `PATCH /player/me`, pre-filled from Google) and can't book until then (409
  `PROFILE_INCOMPLETE`); a booking made online carries `bookings.playerId`, and the game log
  (`GET /player/games`, `utils/players.js`) also lists older bookings with the player's verified
  email. Off unless `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_LOGIN_REDIRECT_URI` are
  set — and then nobody books online (the desk still can). A booking must be `Paid` or
  `Free` to check in. CR-046: **no payment at the counter** — players always pay online, staff
  bookings are a pay link (`payment: "Hold"`, the player pays online by the venue's pay-by time) or
  Free; CR-047: players tap hours on any courts — neighbouring hours on a court join into one
  booking, several bookings are an order (`booking_orders`, `bookings.orderId`) paid by one Xendit
  invoice `order-<orderCode>` with one payment row per booking (each cancels / refunds alone), and the
  running hour is bookable in its first 30 minutes (`runningHourBookable`); no longest booking —
  only opening hours limit a player's booking (`venues.maxBookingMinutes` is unused); CR-049: a
  day may close the next morning (`venue_hours.closesAt` up to 24 h after opening, e.g. `25:00` =
  1 AM) — those late hours belong to the evening's date: availability lists them as `"24:00"`,
  `"25:00"`… (`nextDay`), `toStartLocal()` turns them into real times, `withinHours()` also checks
  the previous day's late window, and `firstBookableDate()` is last night's date while they run; there's no cash anywhere (no Record payment for bookings or games, no Payments → Take
  payment, no Online settlement report; migration 042 made old unpaid games and clips Free).
  **Online payment** goes into **each company's own Xendit account** (PLAN-008 phase C): keys saved
  encrypted, write-only, in Admin → Payments → Online payment (`/admin/company-payments`); every
  Xendit call (`lib/payments/xendit.js`, which takes the account per call) uses the booking's
  venue → company account (`utils/companyPayments.js`; the default company falls back to
  `XENDIT_SECRET_KEY` / `XENDIT_CALLBACK_TOKEN`, others never; a company without Xendit takes no
  online bookings or pay links and drops out of `/book`). Webhooks: `/api/v1/webhooks/xendit/:webhookKey`
  per company (`/webhooks/xendit` = the default company) — its own route family; the
  `x-callback-token` must be that company's, the invoice is read back with its key, and only its
  venues' bookings settle (else `WRONG_COMPANY`); a payment is believed only after reading the invoice back from Xendit, never
  from the webhook body or the checkout redirect (`utils/bookingPayments.js`). Refunds are queued
  in the cancel's transaction and sent after commit; a refused one shows **Refund failed**.
  Booking emails (`utils/bookingEmails.js`) are sent after the commit of the request that causes
  them and never fail it; once-only ones are claimed on their `…SentAt` column. Staff work is under
  the `bookings` permission (money still needs `payments` write); the job is
  `jobs/bookingMaintenance.js` (every minute).
- **Player app (PLAN-009):** `web-app/` is the players' own app (port `4022`, on the same API
  through the `/api/v1` proxy): Discover (`/book`), a venue's booking page, a booking's own page,
  Play (`/me/games`), Profile — the same paths the main app used. The API sends player links
  (booking pages, booking links in emails, the Xendit return, the end of a Google sign-in) to
  `PLAYER_APP_URL` (`utils/clips.js` `playerAppUrl()`, falls back to `APP_URL`); game, clip,
  stream and TV board pages stay on `APP_URL`, and the player app links to them with
  `VITE_MAIN_APP_URL`. With `VITE_PLAYER_APP_URL` set, `front/`'s player paths redirect there
  (`components/PlayerAppRedirect.jsx`).
- **Open Play (PLAN-009 phase C):** a venue's drop-in sessions (`play_sessions`, weekly
  `play_series` made 4 weeks ahead by the minute job, spots in `play_signups`). A session's courts
  are blocked by `court_closures` rows tied to it (`playSessionId`) — so booking, availability,
  the day grid and the TV board treat that time as taken; the Closures API never lists or changes
  them, and `findConflict()` reports them as `OPEN_PLAY` (`ignorePlaySessionId` when moving one).
  Players join at `/api/v1/player/play/*` (free → Confirmed; paid → a `Pending` hold and a Xendit
  invoice `play-<signupCode>` settled by `settleInvoice()` → `utils/playPayments.js`); anyone
  reads `/api/v1/public/open-play[/:playToken]` (first names and levels only). Admin:
  `/api/v1/admin/open-play/*` under the `open_play` permission; refunds also need `payments` write.
  Walk-ins staff add are free (no cash, CR-046).
  Phase D, the queue: checked-in players wait in line (`queueEnteredAt`); `utils/openPlayQueue.js`
  `pickNextGame()` (pure, unit-tested) takes the four who waited longest and splits them fairest;
  `utils/openPlayGames.js` runs it with the session row locked (`/admin/open-play/sessions/:id/queue*`,
  `/games/:id/end|void|swap`); the TV board's `openPlay` and `/player/play/signups/:code/queue`
  show it with first names only.
- **Tournaments (PLAN-009 phase E):** `tournaments` hold their courts for each day with
  `court_closures` rows tied to them (`tournamentId`; `findConflict()` → `TOURNAMENT`); divisions
  (`tournament_divisions`: round robin, knockout, groups then knockout) take teams
  (`tournament_teams` + `tournament_team_players`; a doubles captain's `inviteToken` lets the partner
  join; the entry fee is a Xendit invoice `team-<teamCode>` → `utils/tournamentPayments.js`). The
  draw and scoring are `utils/tournamentBrackets.js` (pure, unit-tested) written by
  `utils/tournaments.js`; winners move on through `nextMatchId`. Admin `/api/v1/admin/tournaments/*`
  (`tournaments` permission; refunds also need `payments` write), anyone `/api/v1/public/tournaments*`
  (no business IDs), players `/api/v1/player/tournaments/*`.
- **Clubs and coaching (PLAN-009 phase F):** `clubs` belong to a venue (`joinPolicy` Open or
  Approval; `club_members` Pending / Active / Removed); a session with `play_sessions.clubId` takes
  that club's Active members only. A clinic is a `play_sessions.kind = 'Clinic'` with a
  `coachName` — everything else is Open Play. Admin `/api/v1/admin/clubs/*` (`clubs` permission),
  anyone `/api/v1/public/clubs*`, players `/api/v1/player/clubs/*`.
- **Backend changes are tested:** `cd back && npm test` (throwaway database, never touches
  `DB_DATABASE`). A new by-ID endpoint gets a test that a `Deleted` record (and, where relevant,
  an Owner-owned one) returns 404 and stays unchanged. There is no CI, so run
  `npm run lint` and `npm test` yourself before reporting a backend change done.
- **Recorder box changes are tested:** `cd edge && npm run lint && npm test`, and `npm run smoke` (a real
  ffmpeg record → cut → watermark run) when recording or clip cutting changes.
- **App changes are bundled, not unit-tested:** `app/` has no test runner or linter. Verify with
  `cd app && npx expo-doctor@latest && npx expo export --platform android --clear`, and try the
  flow on a device or emulator against the API on port `4021` (use the machine's LAN IP).
- **Schema changes are migrations, never `schema.sql`:** `back/database/schema.sql` is the
  frozen baseline — don't edit it. Every schema change (new table, column, index, ENUM, FK,
  backfill) is a **new numbered migration** in `back/database/migrations/`. A migration is
  **immutable once implemented** (committed or applied): never edit, rename or delete it, even
  to fix it — add another migration. The real schema is `schema.sql` + every migration in order.
- **Every shipped change gets a changelog entry:** when you finish a plan, CR, or bug checklist
  (or any other change under `front/`, `back/`, `app/` or `edge/` that will ship), add one entry to
  `docs/changelog/unpublished/` via the `changelog` skill **before reporting done** — one per
  finished checklist / logical change, not per file. Docs/`.claude/`-only changes
  don't get one. **Never bump `version` by hand** — `/publish` picks it from the entries' impact
  and bumps `front/`, `web-app/`, `back/`, `edge/` and `app/` together.
- **One product version:** the web frontend reads `version` from `front/package.json`, injected
  by `vite.config.js` as `import.meta.env.APP_VERSION` (the player app the same from
  `web-app/package.json`). The mobile app keeps the same version in
  `app/package.json`, `app/app.json` (`expo.version`) and `app/src/constants/version.js`. There is
  no version env var — don't add one. EAS owns the app's build numbers.
