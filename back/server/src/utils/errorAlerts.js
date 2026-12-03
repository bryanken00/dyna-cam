import os from "node:os";

import { logger } from "../../config/logger.js";
import { postDiscord } from "../lib/discord/webhook.js";
import { maskRtmpUrl, maskStreamUrl } from "./crypto/secretBox.js";
import { scrubUrl } from "./redact.js";

/**
 * CR-055: error alerts — no Sentry (owner, 2026-12-03). An API 5xx, a
 * background job that failed, or a recorder box's own error report goes to the
 * venue-alerts Discord webhook (lib/discord/webhook.js, ALERT_DISCORD_WEBHOOK_URL);
 * every one is also in the log files already (the caller logs it).
 *
 *  • Scrubbed first (scrubText): no link tokens, query strings, emails, camera
 *    passwords or stream keys — a player's or booking's link never reaches Discord.
 *  • At most one alert per error kind per ALERT_ERROR_WINDOW_MINUTES (10), and at
 *    most ALERT_ERROR_MAX_PER_WINDOW (20) of all kinds together: a burst of the same
 *    error is one message, the next one says how many were held back.
 *  • Never throws and is never awaited by a request: a Discord outage changes nothing.
 *
 * Counts are per API process (each would send its own first alert — fine for one or
 * two processes).
 */

const minutesEnv = (name, fallback) => {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};

const RTSP_OR_RTMP = /\b(rtmps?|rtsps?):\/\/[^\s"'<>]+/gi;
const HTTP_URL = /\bhttps?:\/\/[^\s"'<>]+/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BEARER = /\b(Bearer|Device|App|Player)\s+[A-Za-z0-9._~+/=-]{8,}/g;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A run of 20+ URL-safe characters with letters and digits: a token, a key, a code
const TOKEN_LIKE = /[A-Za-z0-9_-]{20,}/g;

/** An http(s) address safe to show: its origin, and an API path through scrubUrl (BUG-046). */
const scrubHttpUrl = (text) => {
  try {
    const url = new URL(text);
    const path = url.pathname.startsWith("/api/") ? scrubUrl(url.pathname) : "/…";
    return `${url.origin}${path === "/" ? "" : path}`;
  } catch {
    return "[address hidden]";
  }
};

/**
 * Free text (an error message, a box's log line) safe for Discord and the log.
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
export const scrubText = (value, max = 1000) => {
  let text = String(value ?? "");
  text = text.replace(RTSP_OR_RTMP, (url) =>
    /^rtmp/i.test(url)
      ? maskRtmpUrl(url) || "[address hidden]"
      : maskStreamUrl(url) || "[address hidden]"
  );
  text = text.replace(HTTP_URL, scrubHttpUrl);
  text = text.replace(BEARER, (_match, scheme) => `${scheme} [hidden]`);
  text = text.replace(EMAIL, "[email]");
  text = text.replace(TOKEN_LIKE, (run) =>
    UUID.test(run) || !/\d/.test(run) || !/[A-Za-z]/.test(run) ? run : "[hidden]"
  );
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

/** The same error with different numbers or IDs is one kind. */
export const errorKind = (...parts) =>
  parts
    .filter(Boolean)
    .map((part) =>
      scrubText(part, 200)
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id")
        .replace(/\d+/g, "#")
    )
    .join(" | ");

const where = () => {
  const env = process.env.NODE_ENV || "development";
  const app = (process.env.APP_URL || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return [app || os.hostname(), env].join(" · ");
};

/**
 * @param {Object} [opts]
 * @param {typeof postDiscord} [opts.discord]
 * @param {() => number} [opts.now] - ms
 * @param {number} [opts.windowMs]
 * @param {number} [opts.maxPerWindow]
 */
export const createErrorAlerts = ({
  discord = postDiscord,
  now = Date.now,
  windowMs = minutesEnv("ALERT_ERROR_WINDOW_MINUTES", 10) * 60_000,
  maxPerWindow = minutesEnv("ALERT_ERROR_MAX_PER_WINDOW", 20),
} = {}) => {
  /** kind → { sentAt, held } */
  const kinds = new Map();
  let windowStart = 0;
  let sentInWindow = 0;

  /**
   * @param {Object} alert
   * @param {string} alert.kind - what makes two errors "the same" (see errorKind)
   * @param {string} alert.title - e.g. "API error 500", "Job failed: bookingMaintenance"
   * @param {string} [alert.message]
   * @param {Record<string, unknown>} [alert.fields] - requestId, route, venueId… (scrubbed)
   * @returns {Promise<{ sent: boolean, reason?: string }>}
   */
  const alert = async ({ kind, title, message = "", fields = {} }) => {
    try {
      const at = now();
      const seen = kinds.get(kind);
      if (seen && at - seen.sentAt < windowMs) {
        seen.held += 1;
        return { sent: false, reason: "throttled" };
      }
      if (at - windowStart >= windowMs) {
        windowStart = at;
        sentInWindow = 0;
      }
      if (sentInWindow >= maxPerWindow) {
        if (seen) seen.held += 1;
        else kinds.set(kind, { sentAt: 0, held: 1 });
        return { sent: false, reason: "too many alerts" };
      }
      sentInWindow += 1;
      const held = seen?.held || 0;
      kinds.set(kind, { sentAt: at, held: 0 });
      // Forget kinds nobody has seen for a while
      if (kinds.size > 500) {
        for (const [key, value] of kinds) if (at - value.sentAt >= windowMs) kinds.delete(key);
      }

      const lines = [scrubText(message, 1500)];
      for (const [name, value] of Object.entries(fields)) {
        if (value !== undefined && value !== null && value !== "") {
          lines.push(`**${name}:** ${scrubText(value, 300)}`);
        }
      }
      if (held > 0) {
        lines.push(`_${held} more like this since the last alert._`);
      }
      lines.push(`_${where()}_`);
      return await discord({
        embeds: [
          {
            title: `🚨 ${scrubText(title, 200)}`,
            description: lines.filter(Boolean).join("\n"),
            color: 0xdc2626,
          },
        ],
      });
    } catch (err) {
      logger.warn("Error alert not sent", { error: err.message });
      return { sent: false, reason: err.message };
    }
  };

  return { alert };
};

const shared = createErrorAlerts();

/** Send an error alert (fire and forget). See createErrorAlerts. */
export const alertError = (details) => shared.alert(details);

/**
 * An API 5xx (config/express.js's error handler): kind = route + status + message.
 * @param {import("express").Request} req
 * @param {Error} err
 * @param {number} statusCode
 */
export const alertApiError = (req, err, statusCode) => {
  const route =
    `${req.method} ${scrubUrl(req.baseUrl || "")}${req.route?.path || ""}` || req.method;
  const url = scrubUrl(req.originalUrl);
  return alertError({
    kind: errorKind(
      "api",
      statusCode,
      req.route ? route : url,
      err?.code || err?.name,
      err?.message
    ),
    title: `API error ${statusCode}`,
    message: `${err?.name || "Error"}: ${err?.message || "no message"}`,
    fields: {
      request: `${req.method} ${url}`,
      requestId: req.requestId,
      companyId: req.user?.companyId,
      venueId: req.device?.venueId || req.pairedApp?.venueId,
    },
  });
};

/**
 * A background job's run failed (utils/jobRunner.js).
 * @param {string} job
 * @param {Error} err
 */
export const alertJobError = (job, err) =>
  alertError({
    kind: errorKind("job", job, err?.code || err?.name, err?.message),
    title: `Background job failed: ${job}`,
    message: `${err?.name || "Error"}: ${err?.message || "no message"}`,
  });
