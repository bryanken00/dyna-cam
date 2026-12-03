import { logger } from "../../config/logger.js";
import { scrubUrl } from "../utils/redact.js";
import { contextFromRequest } from "../utils/requestContext.js";

/**
 * CR-055: one JSON access-log line per request outside development (where
 * morgan("dev") stays), through the same logger as everything else — so it lands
 * in combined-*.log with the request's ID, company, account / player and venue:
 *
 *   {"message":"GET /api/v1/admin/bookings 200","type":"access","method":"GET",
 *    "url":"/api/v1/admin/bookings","status":200,"durationMs":42,"requestId":"…","companyId":"…"}
 *
 * The URL goes through scrubUrl (BUG-046: no query string, no link tokens). The
 * context is read from the request when it finishes (the `finish` event doesn't
 * carry the request's async context), so a caller identified later in the chain
 * is on the line. A successful /health (the uptime monitor, every minute) isn't logged.
 */
export const accessLog = (req, res, next) => {
  const started = process.hrtime.bigint();
  res.on("finish", () => {
    const path = req.originalUrl || req.url;
    if (res.statusCode < 400 && /\/(health|ready|live)$/.test(path.split("?")[0])) return;
    const url = scrubUrl(path);
    const status = res.statusCode;
    // A 5xx's error line (with its stack) comes from the error handler; this is the request
    logger.log(status >= 500 ? "warn" : "info", `${req.method} ${url} ${status}`, {
      type: "access",
      method: req.method,
      url,
      status,
      durationMs: Number((process.hrtime.bigint() - started) / 1000000n),
      bytes: Number(res.getHeader("content-length")) || undefined,
      ip: req.ip,
      ...contextFromRequest(req),
    });
  });
  next();
};

export default accessLog;
