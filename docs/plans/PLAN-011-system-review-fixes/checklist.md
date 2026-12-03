# PLAN-011 · Fix and improve from the 2026-12-03 system review — Checklist

> Tick items as they land. Plan: [plan.md](plan.md). Each bug's `fix.md` and each CR's
> `checklist.md` holds the detail; tick a line here only when that item's own checklist is
> finished, its status is `Fixed` / `Done`, and its changelog entry is in.

## Before starting

- [x] Plan approved
- [x] Open questions in plan.md answered (or deferred to the item they block)
- [x] CRs approved in their own `request.md` → Approval before each is built

## Phase 1 · Recorder box data safety (branch `fix/review-2026-12-03-box`)

- [x] BUG-038: kept videos survive a power cut and a failed write; no folder deleted at boot; no copy loop; kept copy forgotten only for file errors
- [x] BUG-037: only a repeated `TOKEN_INVALID` from the API revokes the box; recording continues meanwhile
- [x] BUG-039: live links serve only the current live window
- [x] BUG-040: every line of its `fix.md` ticked
- [x] `cd edge && npm run lint && npm test && npm run smoke` passes
- [ ] Box release tried on one pilot venue for a day, then rolled out

## Phase 2 · Production safety (branch `fix/review-2026-12-03-deploy`)

- [x] BUG-041: deploy copies the lock file, removes deleted files, runs as production, ships no source maps
- [x] CR-054: release folders + rollback, backward-compatible migrations, start-up guard, key rotation (no backups, by decision)
- [ ] Tried on the dev server first: the first release deploy (layout move), a `--migrate` deploy, `--rollback`, a key rotation; then production

## Phase 3 · Security (branch `fix/review-2026-12-03-security`)

- [x] BUG-043: real client IP only behind the proxy; IPv6 grouped by /64; pairing pause not platform-wide; password change limited
- [x] BUG-042: a player with any unpaid order can't book again until it's paid or expires; per-player limiter (ships with CR-057's banner)
- [x] BUG-046: tokens stripped from logged URLs and from Sentry in both web apps
- [x] BUG-044: old game codes no longer reveal share links
- [x] BUG-045: private / loopback stream hosts refused by the API and the box (box half in the next box release — box update not rolled out yet)
- [x] `cd back && npm run lint && npm test` passes (708 tests); also `edge` lint + test, `front` / `web-app` lint + build, `app` export

## Phase 4 · Broken flows (branch `fix/review-2026-12-03-flows`)

- [x] BUG-047: day grid, Bookings stats and tournament page stay current
- [x] BUG-048: no double taps while Xendit loads; requests time out; a failed page load keeps the deep link; date change shows loading
- [x] Tried in a browser: the day grid after an Open Play change, a live tournament on two tabs, the player app throttled to Slow 3G — 2026-12-03, all pass (see BUG-047 / BUG-048 `fix.md`)

## Phase 5 · Player booking on phones (branch `cr/review-2026-12-03-player`)

- [ ] CR-057: sticky Book bar, clear picked hours, unpaid-hold Pay button and banner, 44px targets — built, tested and tried at 360 px 2026-12-03; only the requester's sign-off is left
- [x] BUG-050: every line of its `fix.md` ticked
- [x] Tried on a phone at 360 px: pick hours on two courts → pay (sandbox) → back out of Xendit → Pay again from Play — 2026-12-03 in a 360 px phone browser (Android Chrome emulation), not a physical phone; the dev venue has one court, so two separate stretches on it (still one two-game order)

## Phase 6 · Admin desk (branch `cr/review-2026-12-03-admin`)

- [ ] CR-059: Bookings remembers its view; login returns to the page; search and filters; tablet targets; smaller address chunk — built, tested and tried in the browser 2026-12-03; only the requester's sign-off is left
- [x] BUG-049: every line of its `fix.md` ticked

## Phase 7 · Monitoring and hardening

- [ ] CR-055: error alerts to log files + Discord from the API and box, JSON logs, job locks and health, email retries, CI workflow green — built and tested 2026-12-03 (migration 060); acceptance run locally 2026-12-03 (stand-in Discord, three processes, `/health`, request IDs) — it found jobs running once per process and unreadable bodies answered 500, both fixed; the real Discord channel, uptime monitor, a CI run on GitHub and sign-off are left
- [ ] CR-053: box disk-full handling, faster segment index, retry jitter, clock skew, richer heartbeat (its own box release) — built and tested 2026-12-03, smoke OK; on-hardware checks, rollout to every box and sign-off are left
- [ ] CR-056: login lockout and messages, back-office 2FA, HttpOnly refresh cookies + CSP — built and tested 2026-12-03 (migration 061); browser 2026-12-03: slow-down, same message, two tabs / reload / sign-out (Admin, player app) and CSP pass; the back-office authenticator in the browser (dev has no super admin), the suspended-company game (needs a box) and sign-off are left

## Phase 8 · Sharing and offline

- [ ] CR-058: link previews, page titles, offline shell, photo resize — built and tested 2026-12-03; titles, the offline page and a 12 MB photo upload tried in the browser; Messenger previews (deployed nginx), a venue logo loading on Discover and sign-off are left

## Housekeeping (docs only)

- [x] Plan / CR / bug statuses brought in line with what has shipped — 2026-12-03: 21 closed
      (PLAN-003, 006, 007, 008, PLAN-009-player-app-pickleball, PLAN-010 and CR-027–031, 041, 042,
      045–050, 052 → `Done`; BUG-002 → `Fixed`), each with a dated note; the manual checks
      stay unticked. PLAN-005 and CR-040 closed too once their missing changelog entry was added
      (`2026-11-24-videos-on-box-drive-only.md`). Left `In progress`: CR-044 (the requester tied Done to hardening
      and checking every venue box)
- [x] `PLAN-009-player-community` marked superseded; its leftovers in this plan's Backlog —
      2026-12-03: `Superseded` by PLAN-009-player-app-pickleball; #4, #6, #7 extended, #11–#13 added
- [x] Settled open questions closed in PLAN-001 and PLAN-010 — 2026-12-03: PLAN-001 clip length,
      PayMongo, storage; PLAN-010 merged once at the end (`6a4cc22`)
- [ ] `/publish` run for the queued changelog entries
- [x] Root screenshot removed — `Screenshot 2026-11-25 at 2.09.00 PM.png` (an old chat answer, unlinked)

## Found by the acceptance run (2026-12-03)

- [x] CR-055: jobs ran once per process, not once per interval; unreadable request bodies answered 500 and alerted — both fixed (`46421c4`)
- [x] [BUG-051](../../bug-reports/BUG-051-sign-in-limit-counts-successes/bug.md): successful sign-in calls use up the sign-in limit (memory store) — every line of its `fix.md` ticked
- [x] [BUG-052](../../bug-reports/BUG-052-failed-sign-out-keeps-session/bug.md): a failed staff sign-out leaves the session cookie alive (CR-056) — every line of its `fix.md` ticked

## Wrap-up

- [x] Backlog #1–3 (subscription billing, owner reports, highlight reels) have their own PLAN or CR — 2026-12-03: [PLAN-013](../PLAN-013-subscription-billing/plan.md) (Draft), [CR-061](../../change-requests/CR-061-owner-reports/request.md) and [CR-062](../../change-requests/CR-062-highlight-reels/request.md) (Requested); each waits on the owner's answers to its open questions
- [ ] `plan.md` status set to `Done` — after the requester's sign-offs (CR-053–CR-060) and `/publish`
- [x] Changelog entry added only if this plan shipped something not already covered by a BUG/CR entry (`ref: PLAN-011`) — none needed: every change has its BUG/CR entry (the Payments no-match text is in CR-059's, the smoke fix in CR-053's; the rest was docs)
