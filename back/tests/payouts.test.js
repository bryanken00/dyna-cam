// PLAN-015 phase B — payouts: each month DGSports owes every company the online payments
// it collected for it (CR-066, paidTo = 'Platform'), minus refunds and its commission.
// Super admins record each transfer with Paid (it can be less than the balance) until the
// statement is paid. Statements claim their lines, so a refund counts in the month it
// happens and a payment that settles late lands on the next statement.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { startTestApp } from "./helpers/testApp.js";

const FORMAT = "YYYY-MM-DD HH:mm:ss";

describe("payouts to companies (PLAN-015 phase B)", () => {
  let ctx;
  let su;
  let moment;
  let payouts;
  let job;
  const co = {};
  const M = {}; // M[1] = three months ago, M[2] = two months ago, M[3] = last month

  const bo = (method, url, body, token = su.token) => ctx.api(method, `/backoffice${url}`, { token, body });
  const ok = (res, status = 200) => {
    assert.equal(res.status, status, JSON.stringify(res.body));
    return res.data;
  };
  /** A Manila time inside month `m` ("YYYY-MM"), `day` and `hour` into it. */
  const inMonth = (m, day = 10, hour = 12) =>
    moment.tz(`${m}-01`, "YYYY-MM-DD", "Asia/Manila").date(day).hour(hour).format(FORMAT);

  /** A payments row, as a settled checkout would write it. */
  const pay = async (company, amount, paidAt, { paidTo = "Platform", method = "ONLINE", refundedAt = null } = {}) => {
    const [[{ id }]] = await ctx.sql.query(`SELECT UUID() AS id`);
    await ctx.sql.query(
      `INSERT INTO payments (paymentId, venueId, amount, method, provider, paidTo, status, paidAt, refundedAt,
                             dateCreated, dateUpdated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        company.venueId,
        amount,
        method,
        method === "ONLINE" ? "xendit" : null,
        paidTo,
        refundedAt ? "Refunded" : "Paid",
        paidAt,
        refundedAt,
        paidAt,
        paidAt,
      ]
    );
    return id;
  };
  const refund = (paymentId, refundedAt) =>
    ctx.sql.query(`UPDATE payments SET status = 'Refunded', refundedAt = ? WHERE paymentId = ?`, [
      refundedAt,
      paymentId,
    ]);

  const statementOf = async (company, month) => {
    const list = ok(await bo("GET", `/payouts?companyId=${company.companyId}&month=${month}`));
    assert.ok(list.statements.length <= 1);
    return list.statements[0] || null;
  };
  const detail = async (statement) => ok(await bo("GET", `/payouts/${statement.payoutStatementId}`)).statement;
  const paid = (statement, amount, extra = {}) =>
    bo("POST", `/payouts/${statement.payoutStatementId}/payments`, {
      amount,
      paidOn: moment().tz("Asia/Manila").format("YYYY-MM-DD"),
      method: "Bank transfer",
      reference: "BPI-001",
      ...extra,
    });
  const statementRows = async (company) =>
    (await ctx.sql.query(`SELECT * FROM payout_statements WHERE companyId = ? ORDER BY periodStart`, [company.companyId]))[0];

  const setUp = async (name) => {
    const company = await ctx.createCompany(name);
    const res = await ctx.api("POST", "/admin/venues", { token: company.owner.token, body: { name: `${name} Courts` } });
    company.venueId = ok(res, 201).venueId;
    return company;
  };

  before(async () => {
    ctx = await startTestApp();
    su = await ctx.superAdmin();
    ({ moment } = await ctx.importFromBack("server/src/utils/dateUtils.js"));
    payouts = await ctx.importFromBack("server/src/utils/payouts.js");
    job = await ctx.importFromBack("server/src/jobs/payoutStatements.js");
    const start = moment().tz("Asia/Manila").startOf("month");
    for (const n of [1, 2, 3]) M[n] = start.clone().subtract(4 - n, "months").format("YYYY-MM");
    co.a = await setUp("Payout Alpha");
    co.b = await setUp("Payout Bravo");
    co.c = await setUp("Payout Charlie");
  });
  after(async () => {
    await ctx?.stop();
  });

  it("works the amounts in centavos: commission on net, rounded once, a negative net carried", () => {
    const { statementAmounts, payoutStatus, fromCents, toCents } = payouts;
    assert.deepEqual(statementAmounts({ grossCents: 100000, refundCents: 20000, commissionPercent: "10.00" }), {
      grossCents: 100000,
      refundCents: 20000,
      commissionCents: 8000,
      carriedCents: 0,
      netDueCents: 72000,
    });
    // 7.5% of ₱3.33 = 24.975 centavos → 25 (half away from zero), and back again for a refund
    assert.equal(statementAmounts({ grossCents: 333, refundCents: 0, commissionPercent: 7.5 }).commissionCents, 25);
    assert.equal(statementAmounts({ grossCents: 0, refundCents: 333, commissionPercent: 7.5 }).commissionCents, -25);
    // Refunds above what was collected: the commission comes back and the net is negative
    const negative = statementAmounts({ grossCents: 0, refundCents: 50000, commissionPercent: 10 });
    assert.equal(negative.netDueCents, -45000);
    assert.equal(payoutStatus(negative.netDueCents, 0), "NothingDue");
    // …carried into the next month
    assert.equal(
      statementAmounts({ grossCents: 100000, refundCents: 0, commissionPercent: 10, carriedCents: -45000 }).netDueCents,
      45000
    );
    // A positive carry is never taken (only what DGSports is owed back)
    assert.equal(statementAmounts({ grossCents: 0, refundCents: 0, commissionPercent: 0, carriedCents: 500 }).netDueCents, 0);
    assert.equal(payoutStatus(1000, 0), "Unpaid");
    assert.equal(payoutStatus(1000, 400), "PartlyPaid");
    assert.equal(payoutStatus(1000, 1000), "Paid");
    assert.equal(fromCents(-45000), "-450.00");
    assert.equal(fromCents(14995), "149.95");
    assert.equal(toCents("149.95"), 14995);
  });

  it("saves a company's commission %, and refuses one outside 0–100", async () => {
    const path = `/companies/${co.a.companyId}`;
    assert.equal((await bo("PATCH", path, { name: co.a.name, commissionPercent: 101 })).status, 400);
    assert.equal((await bo("PATCH", path, { name: co.a.name, commissionPercent: 10.555 })).status, 400);
    ok(await bo("PATCH", path, { name: co.a.name, commissionPercent: 10 }));
    assert.equal(ok(await bo("GET", path)).company.commissionPercent, 10);
    // Omitted keeps it
    ok(await bo("PATCH", path, { name: co.a.name }));
    assert.equal(ok(await bo("GET", path)).company.commissionPercent, 10);
    const [[audit]] = await ctx.sql.query(
      `SELECT description FROM platform_audit_trail WHERE action = 'COMPANY_UPDATE' AND companyId = ?
       ORDER BY id DESC LIMIT 1`,
      [co.a.companyId]
    );
    assert.match(audit.description, /commission % \(now 10%\)/);

    // Set when onboarding, too (0% unless given)
    const onboarded = ok(
      await bo("POST", "/companies", {
        name: "Payout Delta",
        commissionPercent: 7.25,
        owner: { firstName: "Dee", lastName: "Owner", email: "payout-delta@example.test" },
      }),
      201
    );
    assert.equal(ok(await bo("GET", `/companies/${onboarded.companyId}`)).company.commissionPercent, 7.25);
  });

  it("counts only the company's own ONLINE payments DGSports collected", async () => {
    co.a.m1Payment = await pay(co.a, 1000, inMonth(M[1]));
    await pay(co.a, 500, inMonth(M[1], 11), { paidTo: "Company" }); // into its own account before CR-066
    await pay(co.a, 200, inMonth(M[1], 12), { method: "CASH" });
    await pay(co.b, 700, inMonth(M[1]));
    await pay(co.a, 999, inMonth(M[2])); // a later month: not claimed by M1

    const made = ok(await bo("POST", "/payouts/make", { month: M[1] }));
    assert.equal(made.made.length, 2, "Alpha and Bravo; Charlie had nothing");

    const a = await statementOf(co.a, M[1]);
    assert.equal(a.grossAmount, 1000);
    assert.equal(a.commissionPercent, 10);
    assert.equal(a.commissionAmount, 100);
    assert.equal(a.netDue, 900);
    assert.equal(a.status, "Unpaid");
    assert.ok(a.statementCode.startsWith(`PO-${M[1].replace("-", "")}-`), a.statementCode);
    assert.match(a.statementCode, /^PO-\d{6}-[A-Z0-9]{4}$/);
    const b = await statementOf(co.b, M[1]);
    assert.equal(b.grossAmount, 700);
    assert.equal(b.netDue, 700, "Bravo's commission is 0%");
    assert.equal(await statementOf(co.c, M[1]), null);

    const lines = (await detail(a)).lines;
    assert.equal(lines.length, 1);
    assert.equal(lines[0].amount, 1000);
    assert.equal(lines[0].for, "Online payment");

    // Made twice → still one per company; a month that hasn't ended → refused
    assert.equal(ok(await bo("POST", "/payouts/make", { month: M[1] })).made.length, 0);
    assert.equal((await statementRows(co.a)).length, 1);
    const thisMonth = moment().tz("Asia/Manila").format("YYYY-MM");
    assert.equal((await bo("POST", "/payouts/make", { month: thisMonth })).status, 400);
  });

  it("Paid less than the balance → Partly paid; the rest → Paid; more → 409 PAYOUT_OVERPAID", async () => {
    const a = await statementOf(co.a, M[1]);
    const first = ok(await paid(a, 400), 201);
    assert.equal(first.statement.status, "PartlyPaid");
    assert.equal(first.statement.balance, 500);

    const over = await paid(a, 500.01);
    assert.equal(over.status, 409);
    assert.equal(over.body.code, "PAYOUT_OVERPAID");

    const rest = ok(await paid(a, 500), 201);
    assert.equal(rest.statement.status, "Paid");
    assert.equal(rest.statement.paidAmount, 900);
    assert.equal(rest.statement.balance, 0);
    assert.equal((await paid(a, 1)).body.code, "PAYOUT_OVERPAID");

    // Bad input never reaches it
    assert.equal((await paid(a, 0)).status, 400);
    assert.equal((await paid(a, 10, { method: "" })).status, 400);
    assert.equal((await paid(a, 10, { paidOn: "yesterday" })).status, 400);

    // In the back office's Activity, and in the company's own audit trail as DGSports
    const [[platformRow]] = await ctx.sql.query(
      `SELECT * FROM platform_audit_trail WHERE action = 'PAYOUT_PAYMENT_RECORD' AND companyId = ? ORDER BY id LIMIT 1`,
      [co.a.companyId]
    );
    assert.match(platformRow.description, /Recorded a payout of ₱400\.00/);
    assert.equal(platformRow.platformAdminId, su.admin.platformAdminId);
    const [[companyRow]] = await ctx.sql.query(
      `SELECT * FROM audit_trail WHERE action = 'PAYOUT_PAYMENT_RECORD' AND companyId = ? ORDER BY id LIMIT 1`,
      [co.a.companyId]
    );
    assert.equal(companyRow.accountId, "dgsports");
  });

  it("two Paid at the same time never pay more than is due", async () => {
    const b = await statementOf(co.b, M[1]);
    const replies = await Promise.all([paid(b, 400), paid(b, 400)]);
    assert.deepEqual(replies.map((r) => r.status).sort(), [201, 409]);
    const after = await statementOf(co.b, M[1]);
    assert.equal(after.paidAmount, 400);
    assert.equal(after.status, "PartlyPaid");
  });

  it("removing a payout recorded by mistake keeps it, marked removed, and recounts the statement", async () => {
    const b = await statementOf(co.b, M[1]);
    const [payout] = (await detail(b)).payouts;
    const path = `/payouts/${b.payoutStatementId}/payments/${payout.payoutPaymentId}`;
    assert.equal((await bo("DELETE", path, { reason: "" })).status, 400, "a reason is required");

    const removed = ok(await bo("DELETE", path, { reason: "Typed the wrong amount" }));
    assert.equal(removed.statement.paidAmount, 0);
    assert.equal(removed.statement.status, "Unpaid");
    const [[row]] = await ctx.sql.query(`SELECT * FROM payout_payments WHERE payoutPaymentId = ?`, [
      payout.payoutPaymentId,
    ]);
    assert.equal(row.status, "Deleted");
    assert.equal(row.removeReason, "Typed the wrong amount");
    assert.equal(row.removedBy, su.admin.platformAdminId);
    const shown = (await detail(b)).payouts[0];
    assert.equal(shown.status, "Deleted");
    assert.equal(shown.removeReason, "Typed the wrong amount");

    // Gone already → 404
    assert.equal((await bo("DELETE", path, { reason: "Again" })).status, 404);
  });

  it("a payment that settles late is shown, and Recalculate takes it while nothing is paid", async () => {
    const b = await statementOf(co.b, M[1]);
    await pay(co.b, 300, inMonth(M[1], 28));
    const before = await detail(b);
    assert.deepEqual(before.lateArrivals, { count: 1, amount: 300 });
    assert.equal(before.canRecalculate, true);

    const redone = ok(await bo("POST", `/payouts/${b.payoutStatementId}/recalculate`));
    assert.equal(redone.statement.grossAmount, 1000);
    assert.equal(redone.statement.netDue, 1000);
    assert.equal((await detail(b)).lateArrivals.count, 0);

    // Paid on → can't be recalculated
    const a = await statementOf(co.a, M[1]);
    assert.equal((await detail(a)).canRecalculate, false);
    const refused = await bo("POST", `/payouts/${a.payoutStatementId}/recalculate`);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, "PAYOUT_ALREADY_PAID");
  });

  it("the job makes last month's statements once; late payments and refunds land on the next one", async () => {
    // Alpha: a payment dated M1 settles after M1's statement (already paid) → on M2's;
    // M1's payment is refunded in M2 → off M2's
    await pay(co.a, 250, inMonth(M[1], 30, 23));
    await refund(co.a.m1Payment, inMonth(M[2], 5));
    // Charlie: collected in M2, refunded in M3 with nothing new → M3 negative, carried
    co.c.m2Payment = await pay(co.c, 600, inMonth(M[2]));

    const { db } = await ctx.importFromBack("server/config/express.js");
    job.resetPayoutStatementsJob();
    // On the 1st, or the 2nd before 02:00: not yet
    const firstOfM3 = moment.tz(`${M[3]}-01 12:00`, "YYYY-MM-DD HH:mm", "Asia/Manila");
    assert.deepEqual(await job.runPayoutStatements(db, { now: firstOfM3 }), { month: null, made: 0 });
    const early = moment.tz(`${M[3]}-02 01:59`, "YYYY-MM-DD HH:mm", "Asia/Manila");
    assert.equal((await job.runPayoutStatements(db, { now: early })).month, null);

    const due = moment.tz(`${M[3]}-02 02:00`, "YYYY-MM-DD HH:mm", "Asia/Manila");
    const run = await job.runPayoutStatements(db, { now: due });
    assert.deepEqual(run, { month: M[2], made: 2 }, "Alpha and Charlie; Bravo had nothing in M2");
    assert.equal((await job.runPayoutStatements(db, { now: due })).made, 0);
    job.resetPayoutStatementsJob();
    assert.equal((await job.runPayoutStatements(db, { now: due })).made, 0, "made once, never twice");
    assert.equal((await statementRows(co.a)).length, 2);

    const a2 = await statementOf(co.a, M[2]);
    assert.equal(a2.grossAmount, 999 + 250, "M2's payment and M1's late one");
    assert.equal(a2.refundAmount, 1000, "M1's payment, refunded in M2");
    assert.equal(a2.commissionAmount, 24.9);
    assert.equal(a2.netDue, 224.1);
    // Alpha's paid M1 statement didn't change
    const a1 = await statementOf(co.a, M[1]);
    assert.equal(a1.netDue, 900);
    assert.equal(a1.status, "Paid");

    // Charlie: M2 owed 600; M3 refund only → NothingDue, then carried into M4's
    await refund(co.c.m2Payment, inMonth(M[3], 3));
    ok(await bo("POST", "/payouts/make", { month: M[3] }));
    const c3 = await statementOf(co.c, M[3]);
    assert.equal(c3.netDue, -600);
    assert.equal(c3.status, "NothingDue");
    const nothing = await paid(c3, 10);
    assert.equal(nothing.status, 409);
    assert.equal(nothing.body.code, "PAYOUT_NOTHING_DUE");
  });

  it("the lines download as CSV, refunds as negative amounts", async () => {
    const a2 = await statementOf(co.a, M[2]);
    const res = await ctx.get(`/api/v1/backoffice/payouts/${a2.payoutStatementId}/lines.csv`, {
      headers: { Authorization: `Bearer ${su.token}` },
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/csv/);
    const text = await res.text();
    const rows = text.replace(/^﻿/, "").trim().split("\n");
    assert.equal(rows[0], '"Date","Type","Venue","For","Provider","Amount"');
    assert.equal(rows.length, 4, "two payments and one refund");
    assert.ok(rows.some((r) => r.includes('"Refund"') && r.endsWith(",-1000")));
  });

  it("lists statements with totals, filtered by month, company and status", async () => {
    const all = ok(await bo("GET", `/payouts?month=${M[1]}`));
    assert.equal(all.statements.length, 2);
    assert.deepEqual(all.totals, { netDue: 1900, paid: 900, balance: 1000 });
    const unpaid = ok(await bo("GET", `/payouts?month=${M[1]}&status=Unpaid`));
    assert.deepEqual(
      unpaid.statements.map((s) => s.company.name),
      [co.b.name]
    );
    assert.equal(ok(await bo("GET", "/payouts")).latestMonth, M[3]);
    assert.equal((await bo("GET", "/payouts?month=2026-13")).status, 400);
  });

  it("a company's staff or a player can't reach payouts (401)", async () => {
    assert.equal((await bo("GET", "/payouts", undefined, co.a.owner.token)).status, 401);
    const player = await ctx.signInPlayer({ email: "payout-player@example.com", name: "Payout Player" });
    assert.equal((await ctx.api("GET", "/backoffice/payouts", { player: player.token })).status, 401);
    assert.equal((await bo("GET", "/payouts", undefined, player.token)).status, 401);
  });

  it("a Deleted or unknown statement or payout is a 404, and stays unchanged", async () => {
    assert.equal((await bo("GET", "/payouts/no-such-statement")).status, 404);
    assert.equal((await bo("POST", "/payouts/no-such-statement/recalculate")).status, 404);

    const b = await statementOf(co.b, M[1]);
    await ctx.sql.query(`UPDATE payout_statements SET status = 'Deleted' WHERE payoutStatementId = ?`, [
      b.payoutStatementId,
    ]);
    const [[before]] = await ctx.sql.query(`SELECT * FROM payout_statements WHERE payoutStatementId = ?`, [
      b.payoutStatementId,
    ]);
    assert.equal((await bo("GET", `/payouts/${b.payoutStatementId}`)).status, 404);
    assert.equal(
      (
        await ctx.get(`/api/v1/backoffice/payouts/${b.payoutStatementId}/lines.csv`, {
          headers: { Authorization: `Bearer ${su.token}` },
        })
      ).status,
      404
    );
    assert.equal((await paid(b, 10)).status, 404);
    assert.equal((await bo("POST", `/payouts/${b.payoutStatementId}/recalculate`)).status, 404);
    const [[after]] = await ctx.sql.query(`SELECT * FROM payout_statements WHERE payoutStatementId = ?`, [
      b.payoutStatementId,
    ]);
    assert.deepEqual(after, before);
    assert.equal(ok(await bo("GET", `/payouts?month=${M[1]}`)).statements.length, 1, "not listed");

    // A removed payout, or one of another statement → 404
    const a = await statementOf(co.a, M[1]);
    const [payout] = (await detail(a)).payouts;
    const other = await statementOf(co.a, M[2]);
    assert.equal(
      (await bo("DELETE", `/payouts/${other.payoutStatementId}/payments/${payout.payoutPaymentId}`, { reason: "x" })).status,
      404
    );
    assert.equal((await statementOf(co.a, M[1])).paidAmount, 900);
  });

  it("a statement keeps the commission % it was made with", async () => {
    ok(await bo("PATCH", `/companies/${co.a.companyId}`, { name: co.a.name, commissionPercent: 12.5 }));
    assert.equal((await statementOf(co.a, M[1])).commissionPercent, 10);
    assert.equal((await statementOf(co.a, M[2])).commissionPercent, 10);
  });
});
