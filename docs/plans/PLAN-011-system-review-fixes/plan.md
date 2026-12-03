# PLAN-011 · Fix and improve from the 2026-12-03 system review

> **Status:** Approved · **Created:** 2026-12-03 · **Owner:** bryanken00 · **Checklist:** [checklist.md](checklist.md)
> **Related:** [System review 2026-12-03](../../system-review-2026-12-03.md) · BUG-037 – BUG-052 · CR-053 – CR-059 · [PLAN-010](../PLAN-010-qa-bug-fixes/plan.md) (previous review) · [PLAN-005](../PLAN-005-videos-local-drive-only/plan.md) (box → Drive) · [PLAN-008](../PLAN-008-multi-company-saas/plan.md)

## Goal

Close the 14 bugs and 7 change requests from the 2026-12-03 review in risk order — the recorder
box's data loss first, then production safety, then security, then the broken and awkward flows —
and keep a ranked backlog of new features to plan next.

## Context

The review ([system-review-2026-12-03.md](../../system-review-2026-12-03.md)) read `back/`,
`front/`, `web-app/` and `edge/`. It found the API's security solid, but:

- the recorder box can **delete kept game videos** after a power cut or a failed write, and
  **un-enrols itself on any 401** — at a venue that means no recording until someone is on site;
- deploys can ship the wrong dependencies or run in development mode, and a bad deploy can't be
  rolled back;
- a handful of abuse paths (unpaid holds, rate-limit bypass, a platform-wide pairing pause);
- the phone booking flow buries the Book button, and several Admin pages go stale.

Each bug has its own `bug.md` (root cause with file links) and `fix.md`; each change its own
`request.md` and `checklist.md`. This plan is the order and the shared decisions; the details stay
in those folders and are ticked there as work lands.

| Phase | Items | Why this order |
| --- | --- | --- |
| 1 · Recorder box data safety | [BUG-038](../../bug-reports/BUG-038-box-loses-kept-videos/bug.md), [BUG-037](../../bug-reports/BUG-037-box-unenrols-on-any-401/bug.md), [BUG-039](../../bug-reports/BUG-039-live-link-serves-old-footage/bug.md), [BUG-040](../../bug-reports/BUG-040-recorder-box-minor-issues/bug.md) | Lost game videos and a box that stops recording are the product failing; one box release carries all four |
| 2 · Production safety | [BUG-041](../../bug-reports/BUG-041-deploy-ships-stale-or-dev/bug.md), [CR-054](../../change-requests/CR-054-safe-deploys-and-backups/request.md) | Every later phase ships through the deploy script; with no database backup (owner's decision), rollback must work without one |
| 3 · Security | [BUG-042](../../bug-reports/BUG-042-unpaid-holds-block-courts/bug.md), [BUG-043](../../bug-reports/BUG-043-rate-limits-bypassable/bug.md), [BUG-046](../../bug-reports/BUG-046-link-tokens-in-logs-and-sentry/bug.md), [BUG-044](../../bug-reports/BUG-044-old-game-codes-reveal-games/bug.md), [BUG-045](../../bug-reports/BUG-045-player-stream-reaches-venue-lan/bug.md) | Medium abuse paths, cheapest first; BUG-045's box half rides the next box release |
| 4 · Broken flows | [BUG-047](../../bug-reports/BUG-047-admin-pages-go-stale/bug.md), [BUG-048](../../bug-reports/BUG-048-player-actions-on-slow-networks/bug.md) | Staff get 409s on "free" hours; players double-pay or lose their link on weak signal |
| 5 · Player booking on phones | [CR-057](../../change-requests/CR-057-player-booking-on-phones/request.md), [BUG-050](../../bug-reports/BUG-050-player-pages-minor-issues-round-3/bug.md) | The core money flow on the device most players use |
| 6 · Admin desk | [CR-059](../../change-requests/CR-059-admin-desk-workflow/request.md), [BUG-049](../../bug-reports/BUG-049-admin-minor-issues-round-3/bug.md) | Daily staff friction |
| 7 · Monitoring and hardening | [CR-055](../../change-requests/CR-055-monitoring-and-job-safety/request.md), [CR-053](../../change-requests/CR-053-recorder-box-fleet-hardening/request.md), [CR-056](../../change-requests/CR-056-account-security-hardening/request.md) | Larger work; CR-055's CI makes every later change safer, so it can start early in parallel |
| 8 · Sharing and offline | [CR-058](../../change-requests/CR-058-player-app-sharing-and-offline/request.md) | Growth polish once the flows are right |

## Approach

### Shared decisions

- **Branches.** Unlike PLAN-010's single branch, each phase gets its own branch
  (`fix/review-2026-12-03-<phase>`) and merges to `main` when its items are tested, so the box
  fix isn't held up by UI work. Never merge `standalone` into `main`; cherry-pick a single fix
  there only after asking.
- **Recorder box releases.** Phases 1 and 3 (BUG-045) and CR-053 change `edge/`. Each box release
  must keep working against the current API, and the API must keep serving boxes that haven't
  updated yet. Phase 1 ships as one box release with `npm run smoke` passing; venues are updated by
  hand until the auto-updater (Backlog) exists.
- **Tracking.** Each bug or CR is ticked in its own `fix.md` / `checklist.md`, set to `Fixed` /
  `Done`, and gets its own changelog entry (`ref: BUG-NNN` / `CR-NNN`). This plan's checklist only
  ticks a line when that item's own checklist is finished.
- **CRs need approval** before build (see each `request.md` → Approval). Bugs don't.
- **Migrations** are new numbered files only. The duplicate `049_` prefix is left as is
  (migrations are immutable); new ones continue from the highest number.

### Phase 1 · Recorder box data safety

- **BUG-038.** `writeJsonAtomic` fsyncs the temp file and its folder; a corrupt `videos.json` is
  logged and the list is **rebuilt from the folders** — never delete a folder at boot that isn't
  listed. `VideoStore.save()` chains with a `.catch` like `queue.js`. `adopt()` moves inside the
  try, and `dispatch`'s catch sets a backoff `nextAttemptAt`. `driveFailed` forgets the kept copy
  only on ENOENT or a short read.
- **BUG-037.** Only the API's own envelope with `code: TOKEN_INVALID`, repeated over ~10 minutes,
  marks the box revoked; until then it keeps recording on its cached config.
- **BUG-039.** A live link serves only segments in the current playlist window.

### Phase 2 · Production safety

- **BUG-041.** `push.sh` copies `package-lock.json` and uses `rsync -a --delete`; pm2's default
  `env` is production; the web-app deploy deletes `*.map` after the Sentry upload.
- **CR-054.** Release folders behind a symlink (rollback = one switch); every migration
  backward compatible so code rolls back alone; a start-up guard against development mode; a
  key-version prefix so `DEVICE_SECRET_KEY` can be rotated, with the key kept in DGSI's password
  manager. **No database or uploads backups** — the owner's decision on 2026-12-03 (see Risks).

### Phases 3–8

Each item's own folder holds its design. Cross-item notes:

- BUG-046 (token scrubbing) and CR-055 (error alerts from the API and box to the log files and
  Discord — no Sentry for them) share one scrub helper for credential path segments — build it
  once in BUG-046 and reuse it.
- BUG-043's per-IP fix and BUG-042's per-player limiter both go through
  `utils/rateLimiterService.js`; do BUG-043 first.
- CR-056's HttpOnly refresh cookie changes how all three web clients sign in — a breaking change
  for open sessions (users sign in once more). It sets the release to `major`. It also adds a
  box-side pause for a suspended company, so it rides a box release.
- BUG-042's rule (a player must pay every open booking before booking again) and CR-057's unpaid
  banner and Pay button ship together, so a refused player always sees what to pay.

## Backlog — new features to plan next

Not built in this plan. Each becomes its own PLAN (fully new) or CR (extends a module). **Chosen
first (owner, 2026-12-03): #1 subscription billing, #2 owner reports, #3 highlight reels** — each
gets its doc when its work starts; the rest stay here.

| # | Feature | New plan or CR on | Why |
| --- | --- | --- | --- |
| 1 | Subscription billing for companies (plans per venue / court / box, Xendit recurring) | Plan · back office → [PLAN-012](../PLAN-012-subscription-billing/plan.md) | DGSports' own revenue; the convenience fee is still an open question in PLAN-009 |
| 2 | Occupancy and revenue reports, end-of-day close-out, CSV export | CR · Admin dashboard, Payments → [CR-061](../../change-requests/CR-061-owner-reports/request.md) | What venue owners pay for |
| 3 | Highlight reels from a game's saves, with a share card | CR · CR-025 saves + box clipper → [CR-062](../../change-requests/CR-062-highlight-reels/request.md) | The product's clearest edge over a plain booking app |
| 4 | Push and SMS/Viber notifications | Plan · player notifications | Reminders and Open Play changes reach players off-app. Also PLAN-009-player-community phase C (never built): Expo push to the app (`player_devices` tokens) for a new Open Play at a followed venue, a venue announcement, "starts in 1 hour" and a waitlist spot; in-app notifications exist only for hosted Open Play (`player_notifications`) |
| 5 | Memberships, prepaid hour packs, promo codes | Plan · booking orders | Repeat revenue for venues |
| 6 | Waitlists: a freed slot, Open Play auto-promotion | CR · bookings, Open Play | Fills cancellations. PLAN-009-player-community phase B also had staff marking Open Play no-shows (not built) |
| 7 | Invite partners and split payment | CR · bookings (PLAN-009-player-community phase E, "spots open": others ask for a spot on a booking, the owner accepts, the joiner pays their share) | All four players get the video in Play. Hosted Open Play covers only a free / pay-at-the-court version |
| 8 | Recurring weekly bookings, "book again", add to calendar | CR · bookings | League nights; less friction |
| 9 | Recorder box auto-updater and remote log pull | Plan · edge + device API | Fleet updates are by hand today |
| 10 | In-house player rating from Open Play and tournaments | CR · player sports | Self-reported DUPR today |
| 11 | Venue announcements and a feed of followed venues (new Open Play, news) | CR · venue follows (PLAN-009-player-app-pickleball phase B; from PLAN-009-player-community phase C) | Following a venue today only lists it under Play; followers hear nothing from it |
| 12 | Community posts (text, photo), share a saved highlight's Drive link to a club, player-started clubs with club admins, report a post / club / player, back-office Reports page, public player profiles with a hide-me setting | Plan · player community (from PLAN-009-player-community phases D–E) | Clubs today are venue-run member lists with no social side; posts need moderation before launch |
| 13 | The Expo app's player mode: native booking (A2), Open Play and Communities tabs ("coming" placeholders today), DGSports icon and splash — or point app players to `web-app/` | CR · `app/` player mode (PLAN-009-player-community phase A) | The store app's player side lags `web-app/`; Book only opens the web page |

## Housekeeping (docs only, no changelog)

- Set statuses that no longer match reality: about 8 plans and 17 CRs say `In progress` with only
  manual "tried on a device" lines open; BUG-002 says `Fixing`.
- Mark `PLAN-009-player-community` as superseded by `PLAN-009-player-app-pickleball`, moving what's
  left (push, community posts, "spots open") into the Backlog above.
- Close the settled open questions in PLAN-001 (PayMongo, clip storage, 60-second clips) and
  PLAN-010 ("merge phase by phase?").
- Run `/publish` — 81 entries are queued since 2026-11-17.
- Remove the committed screenshot at the repo root.

## Affected areas

| Area | Files / tables | Change |
| --- | --- | --- |
| Recorder box | `edge/src/{api,index,util,videos,jobs,live,sync,restream,recorder,segments,credentials}.js`, `edge/ecosystem.config.cjs` | Phases 1, 3, 7 |
| Deploy | `back/push.sh`, `front/push.sh`, `web-app/push.sh`, `back/ecosystem.config.cjs`, `docs/cloud-deployment-runbook.md` | Phase 2 |
| API | `back/server/config/express.js`, `utils/rateLimiterService.js`, `utils/redact.js`, `utils/loginLockout.js`, public booking / pairing / games controllers, validators, `jobs/*` | Phases 3, 7 |
| Database | new migration(s) for BUG-044 and CR-056 (2FA) if chosen | Phases 3, 7 |
| Admin | `front/src/services/requests/admin/*`, Bookings, Tournaments, Payments, Clubs, layout, Sentry config | Phases 3, 4, 6 |
| Player app | `web-app/src/pages/Public/{Book,Booking,MyGames,OpenPlaySession,Event,Profile}`, `services/api`, `components/ErrorBoundary.jsx`, Sentry config, `public/site.webmanifest` | Phases 3, 4, 5, 8 |
| CI | `.github/workflows/` (new) | Phase 7 |

## Out of scope

- The Expo app (`app/`): not reviewed this round.
- The Backlog features — each gets its own plan or CR.
- The `standalone` branch.

## Risks

- **No database backup (accepted by the owner, 2026-12-03).** If the API server's disk or database
  is lost, every company, venue, booking, payment record and stored Xendit key goes with it, and a
  bad migration can't be undone. Mitigation inside this plan: backward-compatible migrations (CR-054)
  so a code rollback never needs the old database. Revisit when the first paying company goes live.

- **A box release with a bug stops recording at venues.** Mitigation: `npm test` + `npm run smoke`,
  one pilot venue for a day before the rest, and the old agent kept on the box to roll back.
- **Fsync on every write wears SD cards.** Mitigation: fsync only the small JSON state files, not
  segments; CR-053 makes the segment index append-only.
- **HttpOnly cookies across `front/` and `web-app/` on different origins** need matching
  `SameSite` / domain settings. Mitigation: decide the production domains first (open question).
- **Changing `trust proxy` behind the wrong proxy setup** makes every request share one IP and
  trip the limiters. Mitigation: configure it from an env var and check `req.ip` on staging first.

## Open questions

- [x] Suspended company's recorder boxes and paired phones? **Finish what's in progress, then stop** — the game recording finishes and reaches Drive; no new game, jobs or pairing (CR-056).
- [x] Open unpaid orders per player? **All must be paid before booking again** — one open unpaid order overall, any venue (BUG-042); Open Play and tournament entries aren't counted.
- [x] Pay button on an unpaid booking? **Pays the whole order** (CR-057).
- [x] Back-office second factor? **Authenticator app + 10 recovery codes**; another super admin can still reset it (CR-056).
- [x] Production domains? **Same main domain** for the Admin portal, player app and API (CR-056, CR-058).
- [x] Backups? **None** — no database or uploads backups, not even before migrations; videos stay on the box and in Drive as today (CR-054, Risks).
- [x] `DEVICE_SECRET_KEY` outside the server? **DGSI's password manager** (CR-054).
- [x] Error monitoring for the API and boxes? **Log files + Discord alerts only**, no Sentry (CR-055).
- [x] Logs? **Files on the server for now** (CR-055).
- [x] Backlog first? **Subscription billing, owner reports, highlight reels.**
- [x] The CRs' technical questions took the recommended defaults; each is recorded in its `request.md`.

## Revisions

- 2026-12-03: Created from the 2026-12-03 system review.
- 2026-12-03: Approved with all 7 CRs; open questions answered by the owner. CR-054 drops all
  backups (rollback relies on backward-compatible migrations); CR-055 uses log files + Discord
  instead of Sentry; BUG-042 cap is one unpaid order overall; backlog #1–3 chosen.
- 2026-12-03: Phase 3 decisions (owner): Find a game is retired (BUG-044 — 410, codes that gate
  nothing cleared by migration 059, removed from the app); the stream-address rule covers players'
  own streams only, not staff court streams (BUG-045).
- 2026-12-03: Local acceptance run of the CRs. It found two CR-055 defects (fixed in `46421c4`)
  and two bugs logged on their own: BUG-051 (the sign-in limit counts successful calls when kept
  in memory; older than this plan) and BUG-052 (a failed staff sign-out keeps the CR-056 cookie
  alive). Both added to the checklist.
