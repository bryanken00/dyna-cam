# CR-066 · DGSports collects every online payment

> **Status:** Done · **Requested:** 2026-12-22 · **Requested by:** bryanken00, DGSI · **Size:** L
> **Checklist:** [checklist.md](checklist.md) · **Plan:** [PLAN-015](../../plans/PLAN-015-company-payouts/plan.md) (phase A) · **Related:** [PLAN-008](../../plans/PLAN-008-multi-company-saas/plan.md) phase C (each company's own account, which this replaces), [PLAN-012](../../plans/PLAN-012-tlpe-billeroo-payments/plan.md) (TLPE and Billeroo, in progress), [PLAN-013](../../plans/PLAN-013-subscription-billing/plan.md) (DGSports' own billing account), [CR-060](../CR-060-online-booking-readiness/request.md) (booking readiness)

## Requested change

Companies no longer set up online payment themselves. The whole **Online payment** setup goes
away from the Admin portal. DGSports sets it up once, in the back office, and players at
every company's venues pay into **DGSports' own** payment account. DGSports pays each company
its share **outside the system**.

## Today

- Each company connects its **own** Xendit or TLPE account in Admin → Payments → Online payment.
  A TLPE company also adds its Billeroo details there.
- Players pay straight into that company's account, and refunds come out of it.
- A company that hasn't connected an account takes no online bookings, and its venues drop out of
  the player app's Discover page.
- The default company (Smash Point Group) can use the server's own Xendit keys until it saves its
  own.

## Why

DGSports wants to hold the payment relationship with Xendit and AltPayNet itself, and settle with
each company on its own terms. Companies shouldn't have to open a payment account, hand over keys,
or deal with whitelisting and notification URLs.

## Scope

**In**

- Back office → Settings gets an **Online payment** section, for super admins only. It lets them
  choose Xendit or TLPE, enter the keys (which can be entered but never shown again), add
  Billeroo's details, test the connection, and disconnect. It also shows the one webhook /
  notification URL to give the provider.
- Every company's bookings, orders, Open Play spots and tournament entries are paid into that one
  account, and refunded from it.
- Admin → Payments keeps the list of payments and the refunds, and loses the Online payment card
  and its setup drawer. In their place is one line saying online payment is run by DGSports, and
  whether it's on.
- The venue's booking readiness message says to contact DGSports, not to add Xendit keys.
- Payments made **before** the switch into a company's own account can still be refunded from that
  account (see Open question 1).
- Changing the online payment setup is recorded in the back office's Activity.

**Out**

- Sending companies their share. The transfer happens outside the system. Tracking what is owed
  and what has been paid is [PLAN-015](../../plans/PLAN-015-company-payouts/plan.md) phase B,
  added 2026-12-22.
- DGSports' subscription billing of companies (PLAN-013). It uses a separate account and isn't
  changed here, apart from an update to its notes.
- The courtside app (`app/`). It has no payment setup, and the player's way of paying doesn't
  change.

## Acceptance criteria

- Company staff, the Owner included, see no way to set up online payment anywhere in Admin.
- A super admin connects Xendit, or TLPE with Billeroo, in Back office → Settings. A wrong key is
  refused, and a saved key is never shown again.
- Once it's connected, a player can book and pay online at a venue of **any** company. That venue
  shows on Discover without the company doing anything.
- The payment lands in DGSports' account. It shows in that company's Admin → Payments, and only
  there.
- A cancelled booking, Open Play spot or tournament entry is refunded from DGSports' account.
- A payment made before the switch into a company's own account still refunds, or shows **Refund
  failed** with a reason staff can act on.
- When a super admin disconnects the account, no venue takes new online payments. Bookings already
  paid stay paid.
- The back office's Activity shows who changed the online payment setup, and when.

## Impact

| Area | Detail |
| --- | --- |
| Screens | **Back office → Settings**: a new Online payment section (moved from Admin, with its form). **Admin → Payments**: the Online payment card and drawer are removed, replaced by a read-only line. **Admin → Setup → Venue → Booking rules**: the readiness text changes. Admin → Activity's "Online Payments Setup" filter stays, for old entries. Player app: no change. |
| API | `/api/v1/admin/company-payments/*` is removed. A new `/api/v1/backoffice/payments` (GET / PUT / DELETE, plus `billeroo/retry` and `DELETE billeroo`) works like it on the platform account and writes `platform_audit_trail`. `utils/companyPayments.js` resolves **one platform account** for every venue (`paymentAccountForVenue`, `venuePaysOnline`, `venuePaymentMethods`, `billerooAccountForCompany`). Webhooks: one Xendit URL and one TLPE notification URL for the platform. The per-company `/:webhookKey` URLs keep working only for checkouts opened before the switch. The `WRONG_COMPANY` check doesn't apply to the platform URL, because the invoice reference already names the booking, and booking / order / signup / team codes are unique platform-wide. Refunds go through the account the payment was made into. |
| Data | **Migration 064** (next free): `payments.paidTo` and `payment_checkouts.paidTo` (`'Platform'` / `'Company'`; backfilled `'Company'` for every existing row), so refunds and late webhooks for old payments use the right account. The platform account's keys go in `platform_settings`, encrypted with `secretBox`, like CR-065's settings (no new table). The companies' saved keys stay in `companies`, unused except for refunds of old payments. Billeroo posts get the platform token. `billeroo_posts.companyId` stays, so DGSports can see each company's share. |
| Build / rollout | No app build and no recorder box update. **Deploy order matters:** the platform account must be connected in the back office (or kept on the server's `XENDIT_SECRET_KEY` fallback) right after the deploy, or no venue can take online payment. AltPayNet has to register the platform's single TLPE notification URL and whitelist the same server IP (already done, see PLAN-012). |
| Permissions | No new permission. Super admins only (the back-office token audience). Admin's `payments` permission stays for viewing payments and refunds. Setting up online payment is no longer part of it. |
| Existing users | **Breaking (major).** Owners and staff lose the Online payment setup. Companies that connected their own Xendit or TLPE stop receiving players' money directly: from the switch, it goes to DGSports. Companies that never connected now take online bookings, and their venues appear on Discover. |
| Docs | `CLAUDE.md`'s online payment paragraph (each company's own Xendit account, per-company webhooks) is rewritten. PLAN-012's per-company TLPE setup and the notification-URL item, and PLAN-013's note that `XENDIT_SECRET_KEY` is the default company's, both get a revision line. |
| Size | L: the payment account lookup, webhooks, refunds and Billeroo all change, a new back-office API and page, a migration, and the TLPE / Xendit / Online payment tests rewritten. |

## Open questions

- [x] 1. **Payments made into a company's own account before the switch.** Should their refunds
  still go through that company's saved keys (default: yes; the keys stay, with no screen to edit
  them)? Or should staff handle those refunds by hand?
  **Answer (bryanken00, 2026-12-22):** through the company's saved keys; Refund failed if they're gone.
- [x] 2. **Which companies take online payment?** Every Active company as soon as DGSports'
  account is connected (default)? Or a per-company **Online payment on/off** switch in Back office
  → Companies, for companies DGSports hasn't agreed payouts with yet?
  **Answer (bryanken00, 2026-12-22):** every Active company. No per-company switch.
- [x] 3. **Billeroo SKU and service fee.** One SKU and fee for the whole platform (default)? Or one
  per company, set in the back office, so each company's sales post separately?
  **Answer (bryanken00, 2026-12-22):** one SKU and fee for the platform.
- [x] 4. **A report to help pay companies.** Payouts are outside the system. Should the back office
  still get each company's collected and refunded totals for a period, as a CSV (default: no, not
  in this CR)?
  **Default taken (2026-12-22):** no report in this CR. Superseded the same day: monthly payout
  statements, with Paid, are PLAN-015 phase B.
- [x] 5. **The server's `XENDIT_SECRET_KEY` / `BILLEROO_TOKEN`.** Should they stand in for the
  platform account until a super admin saves one (default: yes, so the deploy keeps working)? Or
  should they be removed?
  **Default taken (2026-12-22):** yes, they stand in until a super admin saves the platform account.

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-22 | Asked directly. Chose one DGSports account for every company over each company's own account set up by super admins. Open questions answered the same day. |
| Signed off | bryanken00 | 2026-12-22 | Every acceptance check tried on the dev server and passed. Left for the deploy: migration 064 on each server, then connect DGSports' account. |
