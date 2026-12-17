// PLAN-012 — the TLPE client's pure parts (lib/payments/tlpe.js): payload signing,
// notification checks (and, BUG-054, what a notification says), our reference, names and
// status codes.

import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import jwt from "jsonwebtoken";

const ACCOUNT = { provider: "tlpe", authorization: "token-0001", secret: "secret-0001", mode: "test" };

describe("TLPE client (PLAN-012)", () => {
  let tlpe;
  before(async () => {
    tlpe = await import("../server/src/lib/payments/tlpe.js");
  });

  const notice = (claims, secret = ACCOUNT.secret, options = {}) =>
    jwt.sign(claims, secret, { algorithm: "HS256", issuer: "TLPE", audience: "TLPE Notification", ...options });

  it("signs a checkout payload HS256 with the Secret, 180 seconds to live", () => {
    const token = tlpe.signPayload("/checkout", "POST", { a: 1 }, ACCOUNT);
    const claims = jwt.verify(token, ACCOUNT.secret, { algorithms: ["HS256"] });
    assert.equal(claims.path, "/checkout");
    assert.equal(claims.method, "POST");
    assert.deepEqual(claims.data, { a: 1 });
    assert.ok(claims.jti);
    assert.equal(claims.exp - claims.iat, 180);
  });

  it("believes a notification only when signed with this Secret, from TLPE, to TLPE Notification", () => {
    assert.equal(tlpe.verifyNotification(notice({ data: { transaction_id: "TX1" } }), ACCOUNT).transactionId, "TX1");
    assert.equal(tlpe.verifyNotification(notice({ data: { transaction_id: "TX1" } }, "other-secret"), ACCOUNT), null);
    assert.equal(
      tlpe.verifyNotification(notice({ data: { transaction_id: "TX1" } }, ACCOUNT.secret, { audience: "x" }), ACCOUNT),
      null
    );
    assert.equal(
      tlpe.verifyNotification(notice({ data: { transaction_id: "TX1" } }, ACCOUNT.secret, { issuer: "x" }), ACCOUNT),
      null
    );
    const stale = notice({ data: { transaction_id: "TX1" }, exp: Math.floor(Date.now() / 1000) - 3600 });
    assert.equal(tlpe.verifyNotification(stale, ACCOUNT), null);
    assert.equal(tlpe.verifyNotification(notice({ data: {} }), ACCOUNT), null);
    assert.equal(tlpe.verifyNotification("not-a-jwt", ACCOUNT), null);
    const unsigned = jwt.sign({ data: { transaction_id: "TX1" } }, null, { algorithm: "none", issuer: "TLPE" });
    assert.equal(tlpe.verifyNotification(unsigned, ACCOUNT), null);
  });

  it("makes a fresh, alphanumeric reference of at most 45 characters", () => {
    const ref = tlpe.tlpeReference("booking-K7QM2P", 1_700_000_000_000);
    assert.match(ref, /^BOOKINGK7QM2PT[A-Z0-9]+$/);
    assert.notEqual(ref, tlpe.tlpeReference("booking-K7QM2P", 1_700_000_000_001));
    assert.ok(tlpe.tlpeReference(`order-${"A".repeat(60)}`).length <= 45);
  });

  it("splits a name into first and last", () => {
    assert.deepEqual(tlpe.splitName("Juan dela Cruz"), { first: "Juan dela", last: "Cruz" });
    assert.deepEqual(tlpe.splitName("Cher"), { first: "Cher", last: "Cher" });
    assert.deepEqual(tlpe.splitName("  "), { first: "Player", last: "Player" });
  });

  it("makes a stable method key from the method's name", () => {
    assert.equal(tlpe.methodKey("GCash"), "GCASH");
    assert.equal(tlpe.methodKey("Credit / Debit Card"), "CREDIT_DEBIT_CARD");
    assert.equal(tlpe.methodKey("  Maya  "), "MAYA");
  });

  it("BUG-054: hands over the notification's result — code in either spelling, and TLPE's reason", () => {
    const declined = notice({
      data: { transaction_id: "TX2", result: { statusCode: "ER.00.00", message: "transaction declined (limit exceeded)" } },
    });
    assert.deepEqual(tlpe.verifyNotification(declined, ACCOUNT), {
      transactionId: "TX2",
      status: "FAILED",
      statusCode: "ER.00.00",
      message: "transaction declined (limit exceeded)",
    });
    const paid = notice({ data: { transaction_id: "TX3", result: { status_code: "OK.00.00" } } });
    assert.equal(tlpe.verifyNotification(paid, ACCOUNT).status, "PAID");
    const bare = tlpe.verifyNotification(notice({ data: { transaction_id: "TX4" } }), ACCOUNT);
    assert.deepEqual([bare.status, bare.statusCode, bare.message], ["UNKNOWN", null, null]);
  });

  it("BUG-056: takes the refund's own ID from TLPE's reply, never the payment's", () => {
    // TLPE's reply to a full refund on its test host (UAT 2026-12-16)
    const reply = {
      path: "/refund",
      data: { transaction_id: "261216014016CCV9877", status_description: "Full refund successful", status_code: "OK.02.00" },
      status: 200,
    };
    assert.equal(tlpe.refundIdOf(reply, "261216013849JPE4115"), "261216014016CCV9877");
    assert.equal(tlpe.refundIdOf({ data: { transaction_id: "TX1" } }, "TX1"), null);
    assert.equal(tlpe.refundIdOf({ data: { refund_id: "RF1" } }, "TX1"), "RF1");
    assert.equal(tlpe.refundIdOf({ status_code: "ER.20.20" }, "TX1"), null);
  });

  it("maps TLPE's status codes", () => {
    assert.equal(tlpe.statusOf("OK.00.00"), "PAID");
    assert.equal(tlpe.statusOf("OK.00.10"), "PROCESSING");
    assert.equal(tlpe.statusOf("OK.01.00"), "PENDING");
    assert.equal(tlpe.statusOf("ER.00.00"), "FAILED");
    assert.equal(tlpe.statusOf("OK.99.99"), "UNKNOWN");
  });
});
