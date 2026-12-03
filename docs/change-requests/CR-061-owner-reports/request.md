# CR-061 · Owner reports: occupancy, revenue, end-of-day close-out and CSV export

> **Status:** Requested · **Requested:** 2026-12-03 · **Requested by:** bryanken00, DGSI · **Size:** L
> **Checklist:** [checklist.md](checklist.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) (Backlog #2) · **Related:** [CR-023](../CR-023-dashboard-insights/request.md) (Dashboard insights), [PLAN-003](../../plans/PLAN-003-court-booking/plan.md) (court booking), [CR-046](../CR-046-pay-online-to-reserve/request.md) (no payment at the counter), [CR-047](../CR-047-pick-slots-multi-court/request.md) (orders), [CR-049](../CR-049-hours-past-midnight/request.md) (hours past midnight), [PLAN-008](../../plans/PLAN-008-multi-company-saas/plan.md) (each company's own Xendit), [PLAN-009](../../plans/PLAN-009-player-app-pickleball/plan.md) (Open Play, tournaments), [CR-059](../CR-059-admin-desk-workflow/request.md) (Payments search)

## Requested change

Give venue owners the numbers they run the business on, in the Admin portal:

- **Occupancy:** how full the courts were. Hours booked against hours open, per court, per venue,
  per day and per hour of the day. Open Play, tournaments and closures each show as their own
  slice, so an owner can tell "empty" from "blocked".
- **Revenue:** what came in. Split by court bookings, Open Play and tournament entries, showing
  money received, refunds and what's left, and how it was paid.
- **End-of-day close-out:** one page per venue and day that answers "did today's money add up?".
  It lists what was paid, what was refunded, refunds that still need someone to act, and who
  didn't show up. It can be saved or printed.
- **CSV export:** download the Payments list, the Bookings list and every report above as a
  spreadsheet file.
- Every report takes a date range and a venue (or all venues), in Philippine time.

There is **no cash** at the venues any more (CR-046): every peso arrives online through the
company's own Xendit account. So close-out isn't counting a till. It's checking that the money
DGSports recorded matches what Xendit shows for that day, and that every refund owed was sent.

## Today

- **Dashboard** (CR-023) shows games *recorded* in the last 7 or 30 days: games per day, peak
  hours, busiest weekdays, and a "cash" card with the payments taken. It counts camera games,
  not bookings. It knows nothing about opening hours, so it can't say how full the courts were.
  Its labels still say "cash".
- **Payments** lists every payment with filters (venue, status, dates, search) and three totals:
  paid today, paid this month, payments today. It doesn't split by source, net refunds out, or
  show the refunds that failed or are still waiting, unless you scroll for "Refund failed" rows.
- **Bookings** shows counts for today, unpaid holds and no-shows this week.
- Nothing can be downloaded except the Audit Trail (CSV, up to 10,000 rows, cut off silently past
  that).
- No page compares a day's payments with Xendit. Owners open Xendit's dashboard and compare by
  eye, and an order (CR-047) is one Xendit invoice but several payment rows here.

## Why

This is what venue owners pay for (PLAN-011 Backlog #2, chosen second by the owner on
2026-12-03). An owner wants to know whether the courts are full, which hours to price up or
promote, how much Open Play and tournaments bring in against court rental, and at the end of
the day that every payment and refund is accounted for. Today the answers sit in three pages and
Xendit's dashboard, worked out by hand.

## Scope

**In**

- A new Admin **Reports** page with three tabs: Occupancy, Revenue and Close-out. It keeps the
  venue, dates and tab in the page address, like Bookings (CR-059).
- Occupancy:
  - **Open hours** are each court's opening hours over the range, from the venue's weekly hours,
    including late hours past midnight (CR-049). Those count toward the evening they belong to.
  - The open hours split into **Booked** (paid or free bookings, whether or not anyone showed
    up, plus older walk-in games that had no booking), **Open Play**, **Tournaments**,
    **Closed** (staff closures) and **Idle**.
  - Headline figures: **Occupancy** = booked ÷ open. **Court use** = booked + Open Play +
    tournaments ÷ open.
  - Broken down by court, venue, day and hour of day. Unpaid holds don't count as booked.
- Revenue:
  - **Received** (payments made in the range), **Refunded** (refunds completed in the range) and
    **Net** (received minus refunded).
  - **Refunds still owed**: queued, sending or failed, shown apart.
  - Split by source (court bookings, Open Play, tournament entries, and "older games and clips"
    from before CR-046) and by method (Online, or Cash for payments from before CR-046).
  - Free bookings and spots are counted, at ₱0.
  - Also shown per venue and per day.
- Close-out for one venue (or all venues) and one day:
  - The day's payments, grouped the way **Xendit** groups them (one line per invoice, so an
    order's several bookings make one line), with the Xendit invoice reference to look up.
  - Refunds completed that day, and refunds still owed (with a link to the payment, where "Repaid
    by hand" already lives).
  - Bookings that day: no-shows, cancellations, expired holds, free bookings and check-ins.
  - Open Play spots that were confirmed but never checked in.
  - Totals by source, and a printable view.
- CSV export:
  - The Payments list and the Bookings list, using the filters on screen.
  - Each report tab: Occupancy, Revenue, and the Close-out summary with its lines.
- Dashboard: a "Reports" link from the insights section for staff who may open Reports. The
  insights' "cash" wording becomes "payments".

**Out**

- A PDF file (the close-out has a print view; the browser saves it as PDF).
- A daily email of the close-out to owners (see Open questions).
- Xendit fees and the payout (settlement) to the bank. Reports show money before Xendit's fees.
- Pulling Xendit's own transaction report automatically, or matching it line by line. The owner
  compares totals and invoice references with Xendit's dashboard.
- Recording a "day closed by …" sign-off.
- Clubs (they have no money) and recorded-game statistics (they stay on the Dashboard).
- Reports across companies for super admins in the back office.
- The mobile app.

## Acceptance criteria

- An owner picks a venue and a week. Reports shows how many court hours were open and how many
  were booked, Open Play, tournaments, closed and idle. The booked share matches a count of that
  week's bookings by hand.
- A venue open until 1 AM counts its 12–1 AM hour toward the evening before, and the hour-of-day
  chart shows it after 11 PM.
- A court closed for half a day shows that time as Closed, not Idle.
- Revenue for a month shows received, refunded and net for court bookings, Open Play and
  tournaments. The three sources add up to the total.
- A refund that Xendit refused shows under "Refunds still owed" until someone marks it repaid by
  hand.
- The close-out for yesterday lists one line per Xendit invoice. Its total matches the "paid"
  total for the same day in the company's Xendit dashboard (with Xendit set to Philippine time).
- The close-out lists that day's no-shows and Open Play players who never checked in.
- Payments and Bookings each have an Export button. The file opens in Excel or Google Sheets with
  the same rows as the filtered list, and peso amounts that add up.
- A name typed as `=HYPERLINK(...)` in a booking exports as plain text, not a formula.
- An export bigger than the limit is refused with a message to narrow the dates, not cut short.
- Staff without the reports permission don't see Reports in the sidebar and can't open it.
  Another company's venues never appear.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Admin: new **Reports** page (`/admin/dyna-cam/reports`, tabs Occupancy / Revenue / Close-out, sidebar under DGSports). **Export CSV** button on Payments and Bookings. Dashboard insights: "cash" → "payments", plus a Reports link. Close-out print stylesheet. |
| API | New `GET /api/v1/admin/reports/{occupancy,revenue,close-out}`, each with `/export` (CSV). New `GET /admin/payments/export` and `GET /admin/bookings/export` using the lists' own filter builders. Every query company-scoped (`inCompanyVenues`) and venue-filtered. Occupancy is worked out in JS from `venue_hours` (incl. CR-049 late hours), `courts`, `bookings` (`Confirmed` / `CheckedIn` / `Completed` / `NoShow`), `recording_sessions` with no `bookingId` (older walk-ins), and `court_closures` split by `playSessionId` / `tournamentId` / neither, clipped to opening hours and the range. The pure part goes in `utils/occupancy.js`, unit-tested. Revenue comes from `payments` (`paidAt` for received, `refundedAt` for refunded, `status = 'Paid' AND refundError IS NOT NULL` for owed), source from which FK is set. The close-out groups payments by `providerRef` (one Xendit invoice per order, CR-047). |
| CSV | A shared `utils/csv.js` (moved from the Audit Trail's `csvCell`): UTF-8 BOM, quotes doubled, CRLF line ends. Text cells starting with `= + - @`, tab or CR get a leading `'`. Numbers are written as numbers and never escaped. Amounts are always positive, with a Type column (Payment / Refund), so a minus sign never turns into text. At most **10,000 rows**: past that the API answers 422 "narrow the dates" instead of cutting the file. The Audit Trail export moves onto the same helper (its silent cut stays as is). |
| Data | **One small migration**, only if the "payment channel" question is answered yes: `payments.providerChannel VARCHAR(30) NULL`, saved from the Xendit invoice when it's settled (GCash, Maya, card, bank…). Older payments show "Online". Plus the permission row below. Nothing else: reports read existing tables. New indexes only if `EXPLAIN` shows a full scan (`payments (venueId, refundedAt)` is the likely one). |
| Permissions | New **`reports`** permission (ADMIN, read): inserted by the migration and `scripts/setup-database.js`, and granted to every company's Owner (`_owner-permissions.js` on re-run). Other roles get it when the Owner ticks it in Roles. The Payments export needs `payments` read and the Bookings export `bookings` read (same as the page). Every export writes an Audit Trail entry (GET routes aren't audited today), with the filters and row count. |
| Build / rollout | None. No app build, no recorder-box update. |
| Existing users | Not breaking. Nobody but Owners sees Reports until a role is given `reports`. |
| Size | L: three report queries, including the occupancy maths over hours, late hours and four kinds of blocked time; five CSV exports; a new permission; tests for numbers, scope and escaping; one new page with three tabs. The checklist carries the build steps. |

## Open questions

Each has a recommended default; the build takes the default unless the owner says otherwise.

- [ ] **Permission:** a new `reports` permission, or reuse `dashboard` / `payments`?
      **Default: new `reports` (read).** Dashboard read is given to desk staff for the court
      board, and revenue and close-out are owner figures. Exports of Payments / Bookings stay
      under those pages' own permissions.
- [ ] **What day does money belong to?** **Default: the calendar day in Philippine time**
      (00:00–23:59) for revenue and close-out, the same as Xendit's dashboard and the Payments
      page. Occupancy uses the **business day**, so late hours past midnight count toward the
      evening (CR-049).
- [ ] **Refunds dated by when they were sent, or against the original payment?** **Default: when
      the refund was completed** (cash basis). That's how Xendit's balance moves, so close-out
      reconciles.
- [ ] **Payment channel (GCash, Maya, card, bank)?** **Default: yes, start saving it** (the one
      small migration). Past payments show "Online", with no back-fill from Xendit. Without it,
      "by method" is only Online vs older Cash.
- [ ] **Xendit fees?** **Default: no.** Reports show money before fees, and say so. Fees and
      payouts are on Xendit's own reports, and the invoice we read back doesn't reliably carry
      them.
- [ ] **A PDF too?** **Default: no file.** The close-out gets a print view, and the browser's
      "Save as PDF" covers it.
- [ ] **A daily close-out email to owners?** **Default: not in this CR.** It needs a send time per
      venue, opt-in and bounce handling. Write a follow-up CR if owners ask, once the close-out
      page is in use.
- [ ] **Player contact details in exports?** **Default: name and booking code only, no email or
      phone.** That's less personal data in loose spreadsheets (Data Privacy Act). Contacts stay in
      the app.
- [ ] **No-shows still count as booked?** **Default: yes.** The court was sold. No-shows are also
      shown on their own.
- [ ] **Row limit and longest range?** **Default: 10,000 rows per export (refused past that), and
      reports up to 366 days.**
- [ ] **Timezone setting?** **Default: Asia/Manila only** (the server's `TIMEZONE`). Stored
      times are already Manila, and there's no per-venue timezone.

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Pending | — | — | — |

## Revisions

- 2026-12-03: created from PLAN-011 Backlog #2.
