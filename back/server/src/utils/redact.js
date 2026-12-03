import { maskRtmpUrl, maskStreamUrl } from "./crypto/secretBox.js";

/**
 * Strip secrets from request data before it is stored or logged (BUG-001).
 *
 * Used by the audit trail (audit_trail.metadata) and the global error handler.
 *
 *  • Any string that is an rtsp(s):// or rtmp(s):// address is masked wherever it
 *    appears — a camera address loses its user:password, a stream address keeps
 *    only the last 4 characters of its key.
 *  • Fields whose name says they hold a secret are dropped.
 *
 * Returns a copy; the input is not changed.
 */
// BUG-046: "key" covers enrollKey, webhookKey, liveKey…; "verifier" the PKCE-style sign-in
const SECRET_NAME_PARTS = ["password", "token", "secret", "salt", "key", "verifier"];
const SECRET_NAMES = new Set(["pin", "code", "key", "otp"]);

const STREAM_URL = /^\s*rtmps?:\/\//i;
const CAMERA_URL = /^\s*rtsps?:\/\//i;

export const isSecretField = (name) => {
  const lower = String(name).toLowerCase();
  return SECRET_NAMES.has(lower) || SECRET_NAME_PARTS.some((part) => lower.includes(part));
};

const maskValue = (value) => {
  if (typeof value !== "string") return value;
  if (STREAM_URL.test(value)) return maskRtmpUrl(value.trim()) || "[address hidden]";
  if (CAMERA_URL.test(value)) return maskStreamUrl(value.trim()) || "[address hidden]";
  return value;
};

export const redactSecrets = (data, depth = 0) => {
  if (data === null || typeof data !== "object") return maskValue(data);
  if (depth > 8) return "[…]";
  if (Array.isArray(data)) return data.map((item) => redactSecrets(item, depth + 1));
  const out = {};
  for (const [name, value] of Object.entries(data)) {
    if (typeof value === "string" && (STREAM_URL.test(value) || CAMERA_URL.test(value))) {
      out[name] = maskValue(value);
    } else if (!isSecretField(name)) {
      out[name] = redactSecrets(value, depth + 1);
    }
  }
  return out;
};

/**
 * Route families where a path segment can be the credential itself: a booking's own
 * link, a game's share link, a TV board link, a stream-setup code, a team invite, a
 * webhook key… (BUG-046). Staff and box routes keep their business IDs — those
 * aren't secrets and are what a log reader needs.
 */
const LINK_ROUTES = /^\/api\/v1\/(public|player|pair|app|webhooks|auth\/google|oauth)(\/|$)/;

/** A route's own words are lower-case ("check-in", "move-options"); a token never is. */
const isRouteWord = (segment) => /^[a-z][a-z-]*$/.test(segment) && segment.length < 20;

/**
 * A request URL safe to log (BUG-046): no query string (Google's `code` / `state`,
 * signed-upload signatures, filters), and on link routes every segment that isn't a
 * route word becomes `:token`.
 *   /api/v1/public/bookings/AbC123…/cancel?x=1 → /api/v1/public/bookings/:token/cancel
 * @param {string} url - req.originalUrl
 */
export const scrubUrl = (url) => {
  const path = String(url ?? "").split(/[?#]/)[0];
  if (!LINK_ROUTES.test(path)) return path;
  return path
    .split("/")
    .map((segment, i) => (i < 3 || !segment || isRouteWord(segment) ? segment : ":token"))
    .join("/");
};
