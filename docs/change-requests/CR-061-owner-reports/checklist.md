# CR-061 · Owner reports: occupancy, revenue, end-of-day close-out and CSV export — Checklist

> Request: [request.md](request.md)

## Before starting

- [ ] Approved (see request.md → Approval)
- [ ] Open questions answered (or defaults taken, recorded in request.md)
- [ ] Load `backend-conventions` and `frontend-conventions`

## Build

### Data and permission

- [ ] Migration (next free number at build time): the `reports` permission (ADMIN), granted
      `read` to every company's Owner role, idempotent like 033 / 050. Add `payments.providerChannel
      VARCHAR(30) NULL` if the channel question is yes. Add an index only where `EXPLAIN` on the
      report queries shows a full scan (likely `payments (venueId, refundedAt)`).
- [ ] `scripts/setup-database.js` (and `setup-database-clean.js`): seed `reports`, "Owner reports"
- [ ] If channel = yes: `lib/payments/xendit.js` `toInvoice()` returns `payment_channel` /
      `payment_method`. `settleInvoice()`, `utils/playPayments.js` and
      `utils/tournamentPayments.js` save it on the payment row. Sandbox returns one. Test.

### API

- [ ] `utils/csv.js`: `csvCell` / `toCsv(header, rows)` moved from `audit-trail.controller.js`.
      UTF-8 BOM, CRLF, quotes doubled, a leading `'` on text starting with `= + - @`, tab or CR.
      JS numbers go out unquoted and unescaped. `sendCsv(res, filename, csv)` sets the headers.
      Filename `<what>-<venue or all>-<from>-<to>.csv`. Audit Trail uses it. Unit test: formula
      triggers, quotes, commas, newlines, numbers, null.
- [ ] `utils/occupancy.js` (pure): given weekly hours (CR-049 late hours), courts with their
      start dates, and windows tagged booked / open-play / tournament / closed, return minutes per
      court × business day × clock hour. Each window is clipped to opening hours and the range. A
      venue-wide closure (`courtId NULL`) applies to every court. Overlaps aren't counted twice
      (precedence: tournament > Open Play > closed > booked). Unit tests: plain day, a 1 AM close,
      a half-day closure, a venue-wide closure, overlapping blocks, a court added mid-range, a
      closed weekday.
- [ ] `controllers/v1/admin/reports.controller.js`, mounted at `/reports` with `requireAuth`, all
      under `checkPermission("reports", null, "read")`. Validator `reports.validator.js`:
      `venueId` optional, `from` / `to` dates (`to` ≥ `from`, at most 366 days), `by`
      (`day` | `hour` for occupancy), `date` for close-out.
  - [ ] `GET /occupancy`: totals, `byCourt`, `byVenue`, `byDay`, `byHour`. Bookings in
        `Confirmed / CheckedIn / Completed / NoShow` (not Pending / Cancelled / Expired /
        Deleted). Games with no `bookingId` and not `Cancelled / Failed` count as booked
        (older walk-ins). Closures are split by `playSessionId` / `tournamentId` / neither.
        Courts not `Deleted`.
  - [ ] `GET /revenue`: received (`status IN ('Paid','Refunded')`, `paidAt` in range), refunded
        (`status = 'Refunded'`, `refundedAt` in range), net, owed (`status = 'Paid' AND
        refundError IS NOT NULL`, any date, split queued / sending / failed by `REFUND_QUEUED` /
        `REFUND_SENDING` / other). Grouped by source (`bookingId` / `playSignupId` /
        `tournamentTeamId` / `sessionId` or `clipId` = older), method, channel, venue, day. Free
        bookings / spots / entries counted from their own tables.
  - [ ] `GET /close-out?date=&venueId=`: payments that day grouped by `providerRef` (one line per
        Xendit invoice; external ID `order-` / `booking-` / `play-` / `team-` + code, rebuilt
        from the row). Older cash rows are one line each. Refunds completed that day. Refunds owed
        (any date) with `paymentId` for the Payments link. Bookings that day by status (NoShow,
        Cancelled, Expired, Free, CheckedIn). Open Play spots `Confirmed` with no `checkedInAt`
        for sessions that ended that day. Totals by source.
  - [ ] `GET /occupancy/export`, `/revenue/export`, `/close-out/export?part=summary|lines`:
        columns below. Over 10,000 rows → 422 "Too many rows: narrow the dates or pick a venue".
- [ ] `GET /payments/export` (`payments` read) and `GET /bookings/export` (`bookings` read). They
      reuse each list's filter builder (pull the WHERE building out of the list handlers so list
      and export can't drift). Declared before `/:id` routes. Same 10,000 cap and 422.
- [ ] Every export writes one `audit_trail` row (action `EXPORT`, module, filters, row count)
      through `recordAudit()` (`middlewares/auditTrail.middleware.js`). GETs aren't audited by the
      middleware.
- [ ] Tests `tests/reports.test.js`:
  - [ ] Occupancy numbers on a seeded week: a late-hours venue, a closure, an Open Play session,
        a tournament day, a no-show, a pending hold that isn't counted.
  - [ ] Revenue: received / refunded / net across two days, a refund in a later range, a failed
        refund in owed, an order's two payments.
  - [ ] Close-out: one line per invoice for an order, no-shows and Open Play no-shows listed.
  - [ ] **Company scope:** another company's `venueId` → 404 (or empty totals) on every report and
        export. "All venues" never includes another company's rows.
  - [ ] `Deleted` venue / court / booking excluded. Owner-only access: staff without `reports`
        → 403 on every `/reports` route.
  - [ ] Exports: header row, a `=cmd` name escaped, a negative-looking text escaped, amounts as
        numbers, the 422 past the cap (lower the cap through an env or param in the test), the
        audit row written.
  - [ ] Payments / Bookings export: same rows as the list for the same filters, under their own
        permission.

### CSV files

| File | One row per | Columns |
| --- | --- | --- |
| Payments | payment | Paid at, Venue, Source (Court booking / Open Play / Tournament / Game / Clip), Court or event, Code, Player or team, Amount, Method (Online / Cash), Channel, Status (Paid / Refunded / Refund owed / Refund failed), Refunded at, Refund error, Xendit invoice, Xendit refund, Received by (older cash), Note, Payment ID |
| Bookings | booking | Booking code, Order code, Venue, Court, Date, Start, End, Hours, Player name, Made by (Online / Desk), Status, Payment status, Price, Checked in at, Cancelled at, Cancelled by, Cancel reason, Created at. No email or phone (open question). |
| Occupancy (`by=day`) | venue × court × business day | Date, Venue, Court, Open h, Booked h, Open Play h, Tournament h, Closed h, Idle h, Occupancy %, Court use % |
| Occupancy (`by=hour`) | venue × court × hour of day | Venue, Court, Hour (late hours after 23), the same hour columns and percentages |
| Revenue | day × venue × source × method | Date, Venue, Source, Method, Channel, Payments, Received, Refunds, Refunded, Net |
| Close-out summary | source × method | Date, Venue, Source, Method, Payments, Received, Refunds, Refunded, Net, Refunds owed |
| Close-out lines | invoice / refund / owed refund / no-show | Type (Payment / Refund / Refund owed / No-show / Open Play no-show / Cancelled / Expired), Time, Venue, Source, Code(s), Name, Xendit invoice, External ID, Amount (positive; 0 for no-shows), Status, Note |

Hours to two decimals, percentages to one, pesos to two (as `tests/money-two-decimals.test.js` expects).

### Front (`front/src`)

- [ ] `services/api/admin/reports.js` + `services/requests/admin/reports.js` (React Query keys
      per report and filter). Exports use `responseType: "blob"` and read a failed export's JSON
      message the way Audit Trail does (`exportErrorMessage`).
- [ ] `pages/Admin/DynaCam/Reports/` (`index.jsx`, `hooks.jsx`, `components/`): venue filter
      (shown with 2+ venues), date range with presets (Today, Yesterday, Last 7 days, This month,
      Last month), tabs. Tab, venue and dates kept in search params (`replace`), like Bookings.
  - [ ] Occupancy: stat cards (open h, occupancy %, court use %), a stacked bar per day (booked /
        Open Play / tournament / closed / idle), an hour-of-day chart with late hours after 11 PM,
        a per-court table. Export (by day / by hour).
  - [ ] Revenue: cards (received, refunded, net, refunds owed), a by-source table that adds up,
        by method / channel, a per-day chart. "Before Xendit fees" note. Export.
  - [ ] Close-out: one-day picker, summary by source, invoice lines with the Xendit reference
        (copy button), refunds owed linking to Payments filtered to that payment, no-shows,
        cancellations. A short "check against Xendit" note (set Xendit to GMT+8, compare the
        day's paid total and invoice IDs). Print stylesheet. Export summary / lines.
  - [ ] Empty, loading and error states. No figures until the request settles.
- [ ] `routes/pageRoutes/AdminRoute.jsx`: Reports under DGSports, `ProtectedRoute module="reports"`,
      and the group's permission list gains `reports`.
- [ ] Payments and Bookings pages: **Export CSV** button with the current filters. Disabled
      while exporting. Shows the 422 message.
- [ ] Dashboard `InsightsSection`: "cash" → "payments". "Open reports" link only when the user
      has `reports` read.
- [ ] Roles page shows the new permission (check its label renders as "Reports").

## Acceptance

- [ ] A week's occupancy at one venue: open, booked, Open Play, tournaments, closed and idle hours
      shown. The booked share matches a hand count.
- [ ] A venue open until 1 AM counts 12–1 AM toward the evening, and the hour chart shows it after
      11 PM.
- [ ] A half-day closure shows as Closed, not Idle.
- [ ] A month's revenue: received, refunded and net per source. The sources add up to the total.
- [ ] A refused refund stays under "Refunds still owed" until marked repaid by hand.
- [ ] Yesterday's close-out has one line per Xendit invoice, and its total matches the company's
      Xendit dashboard for that day (sandbox account).
- [ ] The close-out lists the day's no-shows and Open Play players who never checked in.
- [ ] Payments and Bookings export the filtered rows. The file opens cleanly in Excel and Google
      Sheets, and the amounts add up.
- [ ] A booking name `=HYPERLINK("x","y")` exports as plain text.
- [ ] An export past the limit is refused with the "narrow the dates" message.
- [ ] Staff without `reports` don't see Reports and get 403. Another company's venues never
      appear.

## Wrap-up

- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] Migration applied, or noted as pending for deploy. Re-run of `npm run db:setup` grants
      `reports` to every Owner.
- [ ] Root `CLAUDE.md`: one line on Reports, the `reports` permission and the CSV helper
- [ ] Changelog entry added (`ref: CR-061`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`. PLAN-011 Backlog row 2 noted as built.
