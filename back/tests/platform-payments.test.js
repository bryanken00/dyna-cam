// CR-066 — DGSports collects every online payment. A super admin connects DGSports'
// own Xendit account in the back office (keys write-only, encrypted); every company's
// players pay into it, its webhook settles any venue's booking, and refunds come out of
// it. Companies can't set up online payment any more (Admin only reads whether it's on).
// Money a company collected in its own account before CR-066 (PLAN-008 phase C) is
// still settled by its own webhook and refunded from its own keys.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { fakeXendit } from "./helpers/fakeXendit.js";
import { startTestApp } from "./helpers/testApp.js";

const FORMAT = "YYYY-MM-DD HH:mm:ss";
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const ALL_DAY = EVERY_DAY.map((dayOfWeek) => ({ dayOfWeek, opensAt: "00:00", closesAt: "24:00" }));
const PLATFORM = { secretKey: "xnd_development_dgsports_secret_0000", callbackToken: "dgsports-callback-token" };
const KEYS = {
  a: { secretKey: "xnd_development_company_a_secret_0001", callbackToken: "company-a-callback-token" },
  b: { secretKey: "xnd_development_company_b_secret_0002", callbackToken: "company-b-callback-token" },
};

describe("DGSports' own payment account (CR-066)", () => {
  let ctx;
  let moment;
  let xendit;
  let su;
  let encryptSecret;
  const co = {};
  let playerNo = 0;
  let hoursAhead = 48;

  const as = (company) => (method, url, body) => ctx.api(method, url, { token: company.owner.token, body });
  const bo = (method, url, body, token = su.token) => ctx.api(method, `/backoffice${url}`, { token, body });
  const at = (hoursFromNow) =>
    moment().tz("Asia/Manila").startOf("hour").add(hoursFromNow, "hours").format(FORMAT);
  const webhook = (url, token, body) =>
    ctx.api("POST", `/webhooks/xendit${url}`, { body, headers: { "x-callback-token": token } });
  const bookingRow = async (bookingCode) =>
    (await ctx.sql.query(`SELECT * FROM bookings WHERE bookingCode = ?`, [bookingCode]))[0][0];
  const paymentOf = async (invoiceId) =>
    (await ctx.sql.query(`SELECT * FROM payments WHERE providerRef = ?`, [invoiceId]))[0][0];

  /** A company with a venue, a court and online booking on → { …company, venueId, token, courtKey } */
  const setUp = async (name) => {
    const company = await ctx.createCompany(name);
    const call = as(company);
    company.venueId = (await call("POST", "/admin/venues", { name: `${name} Courts` })).data.venueId;
    await call("POST", "/admin/courts", { venueId: company.venueId, name: "Court 1" });
    const saved = await call("PUT", `/admin/booking-settings/${company.venueId}`, {
      deskHoldMinutes: 30,
      onlineHoldMinutes: 15,
      cancelCutoffHours: 24,
      checkInEarlyMinutes: 10,
      hours: ALL_DAY,
      rates: [{ name: "All day", daysOfWeek: EVERY_DAY, startTime: "00:00", endTime: "24:00", pricePerHour: 400 }],
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const link = await call("POST", `/admin/booking-settings/${company.venueId}/link`);
    company.token = link.data.bookingUrl.split("/book/")[1];
    const page = await ctx.api("GET", `/public/book/${company.token}`);
    company.courtKey = page.data?.courts?.[0]?.key;
    return company;
  };

  /** A player books an hour at the company's venue (a new hour each time) → the reply + invoiceId. */
  const bookOnline = async (company) => {
    playerNo += 1;
    hoursAhead += 2;
    const player = await ctx.signInPlayer({ email: `dgs${playerNo}@example.com`, name: `Dgs Player${playerNo}` });
    const s = at(hoursAhead);
    const res = await ctx.api("POST", `/public/book/${company.token}/bookings`, {
      player: player.token,
      body: {
        courtKey: company.courtKey,
        date: s.slice(0, 10),
        startTime: s.slice(11, 16),
        durationMinutes: 60,
        payMethod: "Online",
      },
    });
    return { res, invoiceId: res.data?.checkoutUrl?.split("/").pop() };
  };

  /** A checkout opened before CR-066 in the company's own account: same booking, its keys. */
  const asCompanyCheckout = async (invoiceId, key) => {
    xendit.invoices.get(invoiceId).account = KEYS[key].secretKey;
    await ctx.sql.query(`UPDATE payment_checkouts SET paidTo = 'Company' WHERE checkoutId = ?`, [invoiceId]);
  };

  /** A company's own Xendit keys and webhook URL, as PLAN-008 phase C saved them. */
  const giveOwnKeys = async (key, webhookKey) => {
    await ctx.sql.query(
      `UPDATE companies
       SET paymentProvider = 'xendit', xenditSecretKeyEnc = ?, xenditCallbackTokenEnc = ?, xenditMode = 'test',
           xenditWebhookKey = ?
       WHERE companyId = ?`,
      [encryptSecret(KEYS[key].secretKey), encryptSecret(KEYS[key].callbackToken), webhookKey, co[key].companyId]
    );
  };

  const cancelWithRefund = (company, bookingId) =>
    as(company)("POST", `/admin/bookings/${bookingId}/cancel`, { reason: "Rain", refund: true });

  before(async () => {
    xendit = fakeXendit({ secrets: [PLATFORM.secretKey, KEYS.a.secretKey, KEYS.b.secretKey] });
    await new Promise((resolve) => xendit.server.listen(0, "127.0.0.1", resolve));
    ctx = await startTestApp({
      env: {
        // No .env keys: nothing takes payments until a super admin connects DGSports' account
        XENDIT_SECRET_KEY: "",
        XENDIT_CALLBACK_TOKEN: "",
        PAYMENT_SANDBOX: "",
        XENDIT_API_URL: `http://127.0.0.1:${xendit.server.address().port}`,
        API_PUBLIC_URL: "https://api.test",
        RATE_LIMIT_PUBLIC_BOOK_POINTS: "1000",
      },
    });
    ({ moment } = await ctx.importFromBack("server/src/utils/dateUtils.js"));
    ({ encryptSecret } = await ctx.importFromBack("server/src/utils/crypto/secretBox.js"));
    su = await ctx.superAdmin();
    co.a = await setUp("Alpha Pickle");
    co.b = await setUp("Bravo Pickle");
  });
  after(async () => {
    await ctx?.stop();
    await new Promise((resolve) => xendit?.server.close(resolve));
  });

  it("gives companies no online payment setup — Admin only reads whether it's on", async () => {
    for (const [method, body] of [
      ["GET"],
      ["PUT", KEYS.a],
      ["DELETE"],
    ]) {
      const res = await as(co.a)(method, "/admin/company-payments", body);
      assert.equal(res.status, 404, `${method} /admin/company-payments`);
    }
    const status = await as(co.a)("GET", "/admin/online-payment");
    assert.equal(status.status, 200, JSON.stringify(status.body));
    assert.deepEqual(status.data.onlinePayment, { on: false, provider: null, runBy: "DGSports" });
    // A company's token can't reach DGSports' setup
    assert.equal((await bo("GET", "/payments", undefined, co.a.owner.token)).status, 401);
    // Nothing takes online payment yet
    assert.equal((await ctx.api("GET", `/public/book/${co.a.token}`)).data.payOnline, false);
  });

  it("lets a super admin connect DGSports' Xendit (checked first) and never returns the keys", async () => {
    const empty = await bo("GET", "/payments");
    assert.equal(empty.status, 200, JSON.stringify(empty.body));
    assert.equal(empty.data.payment.connected, false);
    assert.equal(empty.data.payment.source, "none");

    const wrong = await bo("PUT", "/payments", {
      provider: "xendit",
      secretKey: "xnd_development_not_a_real_key_000000",
      callbackToken: "whatever-token-123",
    });
    assert.equal(wrong.status, 400);

    const saved = await bo("PUT", "/payments", { provider: "xendit", ...PLATFORM });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.data.payment.connected, true);
    assert.equal(saved.data.payment.source, "platform");
    assert.equal(saved.data.payment.mode, "test");
    assert.equal(saved.data.payment.webhookUrl, "https://api.test/api/v1/webhooks/xendit");
    const shown = JSON.stringify((await bo("GET", "/payments")).body);
    assert.ok(!shown.includes(PLATFORM.secretKey) && !shown.includes(PLATFORM.callbackToken));

    // Stored encrypted, in platform_settings
    const [[row]] = await ctx.sql.query(
      `SELECT value FROM platform_settings WHERE settingKey = 'paymentXenditSecretKeyEnc'`
    );
    assert.ok(row.value && !row.value.includes(PLATFORM.secretKey));
    // In the back office's Activity, never with a key
    const [audit] = await ctx.sql.query(
      `SELECT action, metadata FROM platform_audit_trail WHERE action = 'PAYMENT_ACCOUNT_CONNECT'`
    );
    assert.equal(audit.length, 1);
    const [[leaks]] = await ctx.sql.query(
      `SELECT (SELECT COUNT(*) FROM platform_audit_trail WHERE metadata LIKE ? OR metadata LIKE ?)
            + (SELECT COUNT(*) FROM audit_trail WHERE metadata LIKE ? OR metadata LIKE ?) AS n`,
      [`%${PLATFORM.secretKey}%`, `%${PLATFORM.callbackToken}%`, `%${PLATFORM.secretKey}%`, `%${PLATFORM.callbackToken}%`]
    );
    assert.equal(Number(leaks.n), 0);

    const status = await as(co.b)("GET", "/admin/online-payment");
    assert.deepEqual(status.data.onlinePayment, { on: true, provider: "Xendit", runBy: "DGSports" });
  });

  it("takes every company's payments into DGSports' account; its webhook settles them", async () => {
    // Both companies take online bookings without connecting anything
    for (const key of ["a", "b"]) {
      assert.equal((await ctx.api("GET", `/public/book/${co[key].token}`)).data.payOnline, true);
    }
    const a = await bookOnline(co.a);
    assert.equal(a.res.status, 201, JSON.stringify(a.res.body));
    const b = await bookOnline(co.b);
    assert.equal(b.res.status, 201, JSON.stringify(b.res.body));
    for (const { invoiceId } of [a, b]) {
      assert.equal(xendit.invoices.get(invoiceId).account, PLATFORM.secretKey);
      const [[checkout]] = await ctx.sql.query(`SELECT paidTo FROM payment_checkouts WHERE checkoutId = ?`, [
        invoiceId,
      ]);
      assert.equal(checkout.paidTo, "Platform");
      xendit.pay(invoiceId);
    }

    const wrongToken = await webhook("", KEYS.a.callbackToken, { id: a.invoiceId, status: "PAID" });
    assert.equal(wrongToken.status, 401);
    assert.equal((await bookingRow(a.res.data.bookingCode)).status, "Pending");

    for (const booked of [a, b]) {
      const ok = await webhook("", PLATFORM.callbackToken, { id: booked.invoiceId, status: "PAID" });
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      assert.equal(ok.data.outcome, "CONFIRMED");
      const row = await bookingRow(booked.res.data.bookingCode);
      assert.equal(row.status, "Confirmed");
      assert.equal(row.paymentStatus, "Paid");
      assert.equal((await paymentOf(booked.invoiceId)).paidTo, "Platform");
    }
    co.a.paid = await bookingRow(a.res.data.bookingCode);
    co.b.paid = await bookingRow(b.res.data.bookingCode);

    // Each payment shows only in its own company's Admin → Payments
    const listed = async (company) =>
      (await as(company)("GET", "/admin/payments")).data.payments.map((p) => p.bookingId).filter(Boolean);
    assert.deepEqual(await listed(co.a), [co.a.paid.bookingId]);
    assert.deepEqual(await listed(co.b), [co.b.paid.bookingId]);
  });

  it("refunds DGSports' payments from DGSports' account", async () => {
    const res = await cancelWithRefund(co.a, co.a.paid.bookingId);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const refunds = [...xendit.refunds.values()];
    assert.equal(refunds.length, 1);
    assert.equal(refunds[0].account, PLATFORM.secretKey);
    assert.equal((await bookingRow(co.a.paid.bookingCode)).paymentStatus, "Refunded");
  });

  it("still settles a company's own pre-CR-066 checkout through its own webhook, only for its venues", async () => {
    await giveOwnKeys("a", "legacy-key-company-a-0000000000");
    await giveOwnKeys("b", "legacy-key-company-b-0000000000");
    const old = await bookOnline(co.a);
    assert.equal(old.res.status, 201, JSON.stringify(old.res.body));
    await asCompanyCheckout(old.invoiceId, "a");
    xendit.pay(old.invoiceId);

    // DGSports' webhook can't read the company's invoice — ignored
    const platformUrl = await webhook("", PLATFORM.callbackToken, { id: old.invoiceId, status: "PAID" });
    assert.equal(platformUrl.status, 200);
    assert.notEqual(platformUrl.data.outcome, "CONFIRMED");
    // Company B's URL can't confirm company A's booking with B's own invoice
    xendit.invoices.set("inv_forged", {
      id: "inv_forged",
      external_id: `booking-${old.res.data.bookingCode}`,
      amount: 400,
      currency: "PHP",
      status: "PAID",
      account: KEYS.b.secretKey,
    });
    const forged = await webhook("/legacy-key-company-b-0000000000", KEYS.b.callbackToken, {
      id: "inv_forged",
      status: "PAID",
    });
    assert.equal(forged.data.outcome, "WRONG_COMPANY");
    assert.equal((await bookingRow(old.res.data.bookingCode)).status, "Pending");

    const own = await webhook("/legacy-key-company-a-0000000000", KEYS.a.callbackToken, {
      id: old.invoiceId,
      status: "PAID",
    });
    assert.equal(own.status, 200, JSON.stringify(own.body));
    assert.equal(own.data.outcome, "CONFIRMED");
    const payment = await paymentOf(old.invoiceId);
    assert.equal(payment.paidTo, "Company");

    // …and refunds it from the company's own account
    const row = await bookingRow(old.res.data.bookingCode);
    const res = await cancelWithRefund(co.a, row.bookingId);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const refund = [...xendit.refunds.values()].find((r) => r.invoice_id === old.invoiceId);
    assert.equal(refund?.account, KEYS.a.secretKey);
  });

  it("shows Refund failed for an older company payment whose keys are gone", async () => {
    const old = await bookOnline(co.b);
    await asCompanyCheckout(old.invoiceId, "b");
    xendit.pay(old.invoiceId);
    const own = await webhook("/legacy-key-company-b-0000000000", KEYS.b.callbackToken, {
      id: old.invoiceId,
      status: "PAID",
    });
    assert.equal(own.data.outcome, "CONFIRMED");
    await ctx.sql.query(
      `UPDATE companies SET xenditSecretKeyEnc = NULL, xenditCallbackTokenEnc = NULL WHERE companyId = ?`,
      [co.b.companyId]
    );
    const row = await bookingRow(old.res.data.bookingCode);
    await cancelWithRefund(co.b, row.bookingId);
    const payment = await paymentOf(old.invoiceId);
    assert.equal(payment.status, "Paid");
    assert.match(payment.refundError, /company's own payment account/);
    assert.equal([...xendit.refunds.values()].filter((r) => r.invoice_id === old.invoiceId).length, 0);
  });

  it("disconnecting DGSports' account stops online payment everywhere; paid bookings stay paid", async () => {
    const gone = await bo("DELETE", "/payments");
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    assert.equal(gone.data.payment.connected, false);

    for (const key of ["a", "b"]) {
      assert.equal((await ctx.api("GET", `/public/book/${co[key].token}`)).data.payOnline, false);
    }
    const refused = await bookOnline(co.a);
    assert.equal(refused.res.status, 409, JSON.stringify(refused.res.body));

    const s = at(200);
    const courtId = (await as(co.a)("GET", `/admin/courts?venueId=${co.a.venueId}`)).data.courts[0].courtId;
    const desk = await as(co.a)("POST", "/admin/bookings", {
      courtId,
      date: s.slice(0, 10),
      startTime: s.slice(11, 16),
      durationMinutes: 60,
      playerName: "Desk Player",
      email: "desk@example.com",
      payment: "Hold",
    });
    assert.equal(desk.status, 409);
    assert.match(desk.body.message, /ask DGSports/);

    const kept = await bookingRow(co.b.paid.bookingCode);
    assert.equal(kept.status, "Confirmed");
    assert.equal(kept.paymentStatus, "Paid");
    const [audit] = await ctx.sql.query(
      `SELECT action FROM platform_audit_trail WHERE action = 'PAYMENT_ACCOUNT_DISCONNECT'`
    );
    assert.equal(audit.length, 1);
  });
});
