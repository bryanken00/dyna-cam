// PLAN-012 — a fake Billeroo Fulfillment (Post Transaction) for the Billeroo tests.
// Point BILLEROO_API_URL at its server; `mode` makes it answer ok, 500 or 422. Like the
// real one, it refuses a date in the future, read as UTC (BUG-055).

import http from "node:http";

export const fakeBilleroo = ({ token }) => {
  const state = { posts: [], mode: "ok", count: 0 };
  state.server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const reply = (status, body) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.method !== "POST" || req.url !== "/transaction/post") return reply(404, { message: "Not found" });
      if (req.headers.authorization !== token) return reply(401, { message: "Unauthorized" });
      const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      if (state.mode === "500") return reply(500, { message: "Billeroo is down" });
      if (state.mode === "422") return reply(422, { messages: ["sku is invalid"] });
      // BUG-055: like Billeroo, dates are read as UTC and may not be in the future
      const future = ["paymentDate", "postingDate"].filter(
        (key) => Date.parse(`${String(body.payment?.[key]).replace(" ", "T")}Z`) > Date.now() + 5000
      );
      if (future.length) {
        return reply(422, {
          messages: Object.fromEntries(future.map((k) => [`payment.${k}`, ["Must be a date in the past or in the present."]])),
        });
      }
      state.posts.push(body);
      state.count += 1;
      return reply(200, {
        data: { reference: `BR${state.count}`, statusCode: "OK.00.05", statusDescription: "Payment Posted" },
      });
    });
  });
  return state;
};
