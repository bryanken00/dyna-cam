/**
 * CR-056: refresh tokens live in HttpOnly cookies, never in a reply a page
 * script can read or in the browser's storage.
 *
 * One cookie per kind of sign-in, sent back only to that kind's session routes
 * (its `path`), so no other request ever carries it:
 *
 *   staff        dgs_staff_refresh        /api/v1/admin/auth       (login, refresh, logout, me/password)
 *   backoffice   dgs_backoffice_refresh   /api/v1/backoffice/auth
 *   player       dgs_player_refresh       /api/v1/player/session   (session, refresh, logout)
 *
 * Flags: HttpOnly always; Secure in production (COOKIE_SECURE=true elsewhere,
 * over https) — then the name gets the `__Secure-` prefix; SameSite from
 * COOKIE_SAME_SITE (default `strict`: the apps and the API are on one main
 * domain, which is one "site", so every request from the apps still carries it);
 * COOKIE_DOMAIN only when the API is reached under more than one host name
 * (leave empty: the cookie then belongs to exactly the host that set it).
 * ALLOW_CROSS_SITE_CSRF=true (the hybrid dev setup in csrf.middleware.js) means
 * SameSite=None + Secure.
 *
 * CSRF: the staff and back-office routes keep the double-submit CSRF token
 * (csrf.middleware.js). The player routes have none, so a refresh or logout by
 * cookie also needs a trusted Origin (`trustedOrigin`) — on top of SameSite.
 */

const KINDS = {
  staff: { base: "dgs_staff_refresh", path: "/api/v1/admin/auth" },
  backoffice: { base: "dgs_backoffice_refresh", path: "/api/v1/backoffice/auth" },
  player: { base: "dgs_player_refresh", path: "/api/v1/player/session" },
};

const SAME_SITE = new Set(["strict", "lax", "none"]);

/** The cookie flags from the environment (read on each call). */
export const cookieSettings = () => {
  const production = process.env.NODE_ENV === "production";
  const crossSite = process.env.ALLOW_CROSS_SITE_CSRF === "true";
  const secure = production || crossSite || process.env.COOKIE_SECURE === "true";
  const wanted = String(process.env.COOKIE_SAME_SITE || "strict")
    .trim()
    .toLowerCase();
  let sameSite = crossSite ? "none" : SAME_SITE.has(wanted) ? wanted : "strict";
  if (sameSite === "none" && !secure) sameSite = "lax"; // browsers drop SameSite=None without Secure
  const domain = String(process.env.COOKIE_DOMAIN || "").trim() || undefined;
  return { secure, sameSite, domain };
};

/** The cookie's name for a kind (`__Secure-` prefixed when Secure). */
export const refreshCookieName = (kind) =>
  `${cookieSettings().secure ? "__Secure-" : ""}${KINDS[kind].base}`;

const options = (kind) => {
  const { secure, sameSite, domain } = cookieSettings();
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: KINDS[kind].path,
    ...(domain ? { domain } : {}),
  };
};

/**
 * Set the refresh cookie from a signed refresh token ({ token, expiresAt }).
 * @param {import("express").Response} res
 * @param {"staff"|"backoffice"|"player"} kind
 */
export const setRefreshCookie = (res, kind, refreshToken) => {
  res.cookie(refreshCookieName(kind), refreshToken.token, {
    ...options(kind),
    expires: new Date(refreshToken.expiresAt),
  });
};

/** Remove the refresh cookie (sign-out, or a refresh that failed). */
export const clearRefreshCookie = (res, kind) => {
  res.clearCookie(refreshCookieName(kind), options(kind));
};

/** The refresh token the browser sent, or null. */
export const readRefreshCookie = (req, kind) => {
  const value = req.cookies?.[refreshCookieName(kind)];
  return typeof value === "string" && value.length > 0 && value.length <= 4096 ? value : null;
};

/**
 * What a session reply says about the refresh token: when it ends, never the token.
 * @param {{ expiresAt: Date|string, expiresIn?: string }} refreshToken
 */
export const refreshTokenInfo = (refreshToken) => ({
  expiresAt: refreshToken.expiresAt,
  ...(refreshToken.expiresIn ? { expiresIn: refreshToken.expiresIn } : {}),
});

const originOf = (value) => {
  try {
    return new URL(String(value).trim()).origin;
  } catch {
    return null;
  }
};

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Was this request sent by one of our own pages? A request without an Origin
 * header (a native app, a tool, an older same-origin GET) passes — browsers
 * always send Origin on a cross-site POST, and cookies are only sent by
 * browsers. Allowed: APP_URL, PLAYER_APP_URL, FRONTEND_URL, ALLOWED_ORIGINS,
 * the API's own host, and (outside production) localhost.
 * @param {import("express").Request} req
 */
export const trustedOrigin = (req) => {
  const origin = req.get("origin");
  if (!origin) return true;
  const parsed = originOf(origin);
  if (!parsed) return false;

  const allowed = new Set(
    [
      process.env.APP_URL,
      process.env.PLAYER_APP_URL,
      process.env.FRONTEND_URL,
      ...String(process.env.ALLOWED_ORIGINS || "").split(","),
    ]
      .filter((value) => value && String(value).trim())
      .map(originOf)
      .filter(Boolean)
  );
  if (allowed.has(parsed)) return true;

  const { host, hostname } = new URL(parsed);
  if (host === req.get("host")) return true;
  return process.env.NODE_ENV !== "production" && LOCAL_HOSTS.has(hostname);
};
