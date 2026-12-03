import { maskCredentials, truncate } from "./util.js";

/**
 * CR-055: the box reports its own serious errors (every `error`-level log line)
 * to the API — `POST /api/v1/device/errors { scope, message, count, agentVersion }`
 * — which logs it with the box's venue and raises a Discord alert. No Sentry, no
 * new dependency: it goes through the box's own API client.
 *
 *  • Masked twice: the log line already went through maskCredentials (camera
 *    passwords, stream keys, tokens, ENROLL_KEY), and the message is masked again here.
 *  • At most one report per error kind (scope + message, numbers ignored) per
 *    10 minutes, and REPORTS_PER_HOUR in all (the API allows 60 an hour); the
 *    next report of a kind says how many times it happened meanwhile (`count`).
 *  • Best effort and never in the way: never throws, never awaited, nothing
 *    logged about itself (that would report itself). Offline → it waits a minute
 *    before trying again; an API without the route (404, older API) or a 429 → it
 *    rests for an hour / the Retry-After.
 */

export const REPORT_WINDOW_MS = 10 * 60_000;
export const REPORTS_PER_HOUR = 30;
const HOUR_MS = 60 * 60_000;
const OFFLINE_PAUSE_MS = 60_000;

/** The same error with other numbers (clip IDs, sizes, times) is one kind. */
export const reportKind = (scope, message) =>
  `${scope}|${String(message).replace(/\d+/g, "#").slice(0, 200)}`;

/** A log scope as the API accepts it: letters, digits and . _ : - (1–40). */
const cleanScope = (scope) =>
  String(scope || "box")
    .replace(/[^A-Za-z0-9_.:-]/g, "-")
    .slice(0, 40) || "box";

export class ErrorReporter {
  /**
   * @param {object} opts
   * @param {(body: { scope: string, message: string, count: number, agentVersion?: string }) => Promise<unknown>} opts.send
   *   - api.reportError
   * @param {string} [opts.agentVersion]
   * @param {() => number} [opts.now]
   * @param {number} [opts.windowMs]
   * @param {number} [opts.perHour]
   */
  constructor({
    send,
    agentVersion,
    now = Date.now,
    windowMs = REPORT_WINDOW_MS,
    perHour = REPORTS_PER_HOUR,
  }) {
    this.send = send;
    this.agentVersion = agentVersion;
    this.now = now;
    this.windowMs = windowMs;
    this.perHour = perHour;
    /** kind → { sentAt, held } */
    this.kinds = new Map();
    /** When each recent report went out (ms), for the hourly cap. */
    this.sentTimes = [];
    this.pausedUntil = 0;
    /** The report on its way, if any (tests wait on it). */
    this.pending = null;
    this.report = this.report.bind(this);
  }

  /**
   * One error log line. Returns at once; the report (if any) goes in the background.
   * @param {string} scope
   * @param {string} message - already masked by log.js
   */
  report(scope, message) {
    try {
      const at = this.now();
      const text = truncate(maskCredentials(String(message ?? "")).trim(), 1000);
      if (!text) return;
      const safeScope = cleanScope(scope);
      const kind = reportKind(safeScope, text);
      const seen = this.kinds.get(kind) || { sentAt: -Infinity, held: 0 };
      this.kinds.set(kind, seen);
      this.sentTimes = this.sentTimes.filter((t) => at - t < HOUR_MS);
      if (
        at - seen.sentAt < this.windowMs ||
        at < this.pausedUntil ||
        this.pending ||
        this.sentTimes.length >= this.perHour
      ) {
        seen.held += 1;
        return;
      }
      if (this.kinds.size > 500) {
        for (const [key, value] of this.kinds) {
          if (at - value.sentAt >= this.windowMs && key !== kind) this.kinds.delete(key);
        }
      }

      const count = seen.held + 1;
      const previous = seen.sentAt;
      seen.sentAt = at;
      seen.held = 0;
      this.sentTimes.push(at);
      this.pending = Promise.resolve()
        .then(() =>
          this.send({
            scope: safeScope,
            message: text,
            count,
            ...(this.agentVersion ? { agentVersion: this.agentVersion } : {}),
          })
        )
        .catch((err) => {
          // Not delivered: count it again next time
          seen.sentAt = previous;
          seen.held += count;
          this.sentTimes.pop();
          const status = err?.status ?? 0;
          if (status === 404) this.pausedUntil = this.now() + HOUR_MS;
          else if (status === 429)
            this.pausedUntil = this.now() + (err.retryAfterMs || this.windowMs);
          else this.pausedUntil = this.now() + OFFLINE_PAUSE_MS;
        })
        .finally(() => {
          this.pending = null;
        });
    } catch {
      // Reporting must never break the box
    }
  }
}
