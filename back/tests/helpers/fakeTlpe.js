// PLAN-012 — a fake TLPE (AltPayNet's payment gateway) for the TLPE tests: payment
// methods, signed checkouts, /sync, /report, refunds, and signed notifications. Point
// TLPE_API_URL at its server. Like the real one (BUG-054), /sync and /refund take plain
// JSON: a body with only a signed `payload` is refused with 422.

import crypto from "node:crypto";
import http from "node:http";
import jwt from "jsonwebtoken";

// Like TLPE's, each GET /options hands out a fresh random code per method (a JWT there)
export const TLPE_METHODS = [
  { value: "GCash", image: "https://img.test/gcash.png" },
  { value: "Credit / debit card", image: null },
];

/**
 * @param {{ accounts: Array<{ authorization: string, secret: string }> }} options — like
 *   real TLPE, an account sees only its own transactions
 */
export const fakeTlpe = ({ accounts }) => {
  const state = {
    transactions: new Map(), // id → { id, reference, amount, option, status, message, account, customer, callbackUrl }
    refunds: [], // { transactionId, amount, partial, reason }
    calls: [],
    syncs: [], // transaction_id of every /sync (BUG-054: how often we ask)
    refuseRefunds: false,
    count: 0,
    issued: new Map(), // option code → method name
  };
  const json = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const read = (req) =>
    new Promise((resolve) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const text = Buffer.concat(chunks).toString();
        resolve(text ? JSON.parse(text) : null);
      });
    });

  /** POST /checkout: a JWT signed with the account's Secret, with TLPE's claims. */
  const checkout = (res, account, body) => {
    let claims;
    try {
      claims = jwt.verify(body?.payload, account.secret, { algorithms: ["HS256"] });
    } catch {
      return json(res, 401, { status_code: "ER.01.02", status_message: "Bad signature" });
    }
    if (claims.path !== "/checkout" || claims.method !== "POST" || !claims.jti || !claims.exp) {
      return json(res, 400, { status_code: "ER.01.03", status_message: "Bad claims" });
    }
    const { payment, customer, route } = claims.data;
    if (!/^[A-Za-z0-9]{1,45}$/.test(payment.merchant_reference_id)) {
      return json(res, 422, { status_code: "ER.02.01", status_message: "Bad reference" });
    }
    if (!state.issued.has(payment.option)) {
      return json(res, 422, { status_code: "ER.02.02", status_message: "Unknown option" });
    }
    const id = `TX${String(++state.count).padStart(6, "0")}`;
    state.transactions.set(id, {
      id,
      reference: payment.merchant_reference_id,
      amount: payment.amount,
      option: state.issued.get(payment.option),
      description: payment.description,
      status: "OK.01.00",
      account,
      customer,
      callbackUrl: route.callback_url,
    });
    return json(res, 200, {
      status_code: "OK.01.00",
      data: { transaction_id: id, payment_url: `https://pay.tlpe.test/${id}` },
    });
  };

  /** /sync and /refund are plain JSON, as TLPE has them — a signed-only body has no transaction_id. */
  const notPlain = (req, body) =>
    req.method === "POST" && ["/sync", "/refund"].includes(req.url) && (!body?.transaction_id || !body?.notify_user);
  const refusePlain = (res) =>
    json(res, 422, {
      status: 422,
      messages: { transaction_id: ["is required"], notify_user: ["is required"] },
      data: { status_code: "ER.02.30", status_description: "Invalid client request due to 'invalid parameters'" },
    });

  /** GET /report/:id — the whole transaction, with TLPE's words for its result. */
  const report = (res, t) => {
    if (!t) return json(res, 404, { data: { status_code: "ER.02.30" } });
    return json(res, 200, {
      transaction_id: t.id,
      payment: { amount: String(t.amount), merchant_reference_id: t.reference },
      result: { status_code: t.status, message: t.message || null },
    });
  };

  state.server = http.createServer(async (req, res) => {
    const body = await read(req);
    state.calls.push(`${req.method} ${req.url}`);
    const account = accounts.find((a) => req.headers.authorization === a.authorization);
    if (!account) return json(res, 401, { status_code: "ER.01.01", status_message: "Unauthorized" });
    const mine = (id) => {
      const t = state.transactions.get(id);
      return t && t.account === account ? t : null;
    };

    if (req.method === "GET" && req.url === "/options") {
      const data = TLPE_METHODS.map((m) => {
        const code = `eyJ.${crypto.randomBytes(12).toString("base64url")}.sig`;
        state.issued.set(code, m.value);
        return { code, value: m.value, image: m.image };
      });
      return json(res, 200, { data });
    }

    if (req.method === "POST" && req.url === "/checkout") return checkout(res, account, body);

    if (notPlain(req, body)) return refusePlain(res);
    const data = body;
    const reportOf = req.method === "GET" && req.url.match(/^\/report\/([^/]+)$/);
    if (reportOf) return report(res, mine(decodeURIComponent(reportOf[1])));
    if (req.method === "POST" && req.url === "/sync") {
      state.syncs.push(data.transaction_id);
      const t = mine(data?.transaction_id);
      if (!t) return json(res, 404, { status_code: "ER.10.00", status_message: "Not found" });
      return json(res, 200, { data: { transaction_id: t.id, status_code: t.status } });
    }
    if (req.method === "POST" && req.url === "/refund") {
      const t = mine(data?.transaction_id);
      if (!t || t.status !== "OK.00.00") return json(res, 200, { status_code: "ER.20.01", status_message: "Not refundable" });
      if (state.refuseRefunds) return json(res, 200, { status_code: "ER.20.05", status_message: "Refused" });
      const partial = data.amount !== undefined;
      // BUG-056: as TLPE answers — the refund is a transaction of its own, with a new ID
      const refundId = `RF${state.refunds.length + 1}${t.id}`;
      state.refunds.push({ transactionId: t.id, refundId, amount: partial ? data.amount : t.amount, partial, reason: data.reason });
      const statusCode = partial ? "OK.04.00" : "OK.02.00";
      return json(res, 200, {
        path: "/refund",
        data: {
          transaction_id: refundId,
          status_code: statusCode,
          status_description: partial ? "Partial refund successful" : "Full refund successful",
        },
        message: "Request processed successfully",
        status: 200,
      });
    }
    return json(res, 404, { status_code: "ER.99.99", status_message: "No such endpoint" });
  });

  /** The player pays on TLPE's page. */
  state.pay = (id) => {
    state.transactions.get(id).status = "OK.00.00";
  };
  /** The payment is declined on TLPE's page (BUG-054), with TLPE's reason. */
  state.fail = (id, message = "transaction declined (limit exceeded)") => {
    const t = state.transactions.get(id);
    t.status = "ER.00.00";
    t.message = message;
  };
  /**
   * A notification TLPE would send for this transaction, signed with `secret` — with
   * its current result (code and message) unless `result` is given.
   */
  state.notification = (id, secret, result) => ({
    payload: jwt.sign({ data: notificationData(id, result) }, secret, {
      algorithm: "HS256",
      issuer: "TLPE",
      audience: "TLPE Notification",
      expiresIn: 180,
    }),
  });
  const notificationData = (id, result) => {
    const t = state.transactions.get(id);
    const r = result || (t ? { status_code: t.status, message: t.message || null } : null);
    return r ? { transaction_id: id, result: r } : { transaction_id: id };
  };
  return state;
};
