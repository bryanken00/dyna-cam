# System review — 2026-12-03

A read-only review of `back/`, `front/`, `web-app/` and `edge/` across five areas: API security,
the Admin portal, the player app, the recorder box, and product / operations gaps. Each finding
was traced in code, and the most serious ones were re-checked by a second reader. The fixes are
ordered in [PLAN-011](plans/PLAN-011-system-review-fixes/plan.md); every bug and change has its
own folder.

**Bottom line:** the API's security is solid — no critical or high finding in company scoping,
tokens, payments or uploads. The real risks are the recorder box (it can lose kept game videos or
stop recording), the production setup (deploys and backups), and the phone booking flow.

## Bugs

| ID | Severity | Area | Symptom |
| --- | --- | --- | --- |
| [BUG-037](bug-reports/BUG-037-box-unenrols-on-any-401/bug.md) | High | edge | Any 401 (even from a proxy) un-enrols the box and stops recording |
| [BUG-038](bug-reports/BUG-038-box-loses-kept-videos/bug.md) | Critical | edge | A power cut or failed write can delete kept game videos or loop the game copy |
| [BUG-039](bug-reports/BUG-039-live-link-serves-old-footage/bug.md) | Medium | edge | A live link can fetch earlier players' footage on the same court |
| [BUG-040](bug-reports/BUG-040-recorder-box-minor-issues/bug.md) | Low | edge | Timer leak, unkilled restream, password masking gaps, crash-loop camera lockouts |
| [BUG-041](bug-reports/BUG-041-deploy-ships-stale-or-dev/bug.md) | High | ops | Deploy skips the lock file, leaves removed files, can run as development, ships source maps |
| [BUG-042](bug-reports/BUG-042-unpaid-holds-block-courts/bug.md) | Medium | back | One player can keep a venue's day blocked with unpaid holds |
| [BUG-043](bug-reports/BUG-043-rate-limits-bypassable/bug.md) | Medium | back | Per-IP limits can be bypassed; anyone can pause pairing for every company |
| [BUG-044](bug-reports/BUG-044-old-game-codes-reveal-games/bug.md) | Medium | back | Old 6-character game codes still return the game's share link |
| [BUG-045](bug-reports/BUG-045-player-stream-reaches-venue-lan/bug.md) | Medium | back, edge | A player's stream address can point the box at the venue's own network |
| [BUG-046](bug-reports/BUG-046-link-tokens-in-logs-and-sentry/bug.md) | Medium | back, front, web-app | Link tokens reach logs and Sentry |
| [BUG-047](bug-reports/BUG-047-admin-pages-go-stale/bug.md) | Medium | front | Day grid, Bookings stats and tournament scores go stale |
| [BUG-048](bug-reports/BUG-048-player-actions-on-slow-networks/bug.md) | Medium | web-app | Double taps, endless spinners and lost deep links on slow networks |
| [BUG-049](bug-reports/BUG-049-admin-minor-issues-round-3/bug.md) | Low | front | Admin minor issues, round 3 |
| [BUG-050](bug-reports/BUG-050-player-pages-minor-issues-round-3/bug.md) | Low | web-app | Player page minor issues, round 3 |

## Changes

| ID | Size | Area | What |
| --- | --- | --- | --- |
| [CR-053](change-requests/CR-053-recorder-box-fleet-hardening/request.md) | L | edge | Disk-full handling, segment index speed, retry jitter, clock skew, richer heartbeat |
| [CR-054](change-requests/CR-054-safe-deploys-and-backups/request.md) | M | ops | Release folders with rollback, backward-compatible migrations, start-up guard, key rotation (no backups, by decision) |
| [CR-055](change-requests/CR-055-monitoring-and-job-safety/request.md) | L | back, edge, ops | Error alerts to logs + Discord, JSON logs, job locks, job health, email retries, CI |
| [CR-056](change-requests/CR-056-account-security-hardening/request.md) | L | back, front, web-app | Login lockout and messages, back-office 2FA, HttpOnly refresh cookies + CSP |
| [CR-057](change-requests/CR-057-player-booking-on-phones/request.md) | M | web-app | Sticky Book bar, clearer picked hours, unpaid-hold reminders, tap targets |
| [CR-058](change-requests/CR-058-player-app-sharing-and-offline/request.md) | M–L | web-app | Link previews, page titles, offline shell, photo resize |
| [CR-059](change-requests/CR-059-admin-desk-workflow/request.md) | M | front, back | Bookings remembers its view, back-to-page after login, search and filters, tablet targets |

## Good to have (not yet planned)

Each becomes its own plan or CR when chosen; see PLAN-011 → Backlog.

- Subscription billing for companies (DGSports' own revenue)
- Occupancy and revenue reports for venue owners, end-of-day close-out
- Memberships, prepaid hour packs, promo codes
- Highlight reels from a game's saves, with a share card
- Invite partners and split payment on a booking
- Waitlists: a freed slot, Open Play auto-promotion
- Push and SMS/Viber notifications
- Recurring weekly bookings, "book again", add to calendar
- In-house player rating from Open Play and tournament results
- Recorder box auto-updater and remote diagnostics

## Done well (keep it this way)

- Company scoping on every Admin query, re-checked after row locks; permission self-grant guard.
- RS256 tokens with separate audiences; refresh rotation with reuse detection; Google sign-in nonce,
  PKCE-style app flow and an allow-listed return path.
- Payments believed only after reading the invoice back from Xendit; constant-time callback
  tokens; amounts checked in cents; idempotent webhooks.
- Signed, expiring upload links with magic-byte checks; no SQL built from user input.
- Recorder box: ffmpeg run from argument arrays, HTTPS-only API, 0600 secrets, resumable Drive
  uploads from Google's own offset, HMAC live links with `timingSafeEqual`.
- Player app: robust cross-tab sessions, correct Manila time on any phone, payment status from the
  server, not the redirect.
