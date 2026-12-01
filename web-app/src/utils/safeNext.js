/**
 * BUG-017: only a player page of this app — never another site. The same rule as the
 * API's `safeReturnPath` (back/server/src/utils/googleSignIn.js): a plain path under one
 * of the player pages, a plain query. A bare "starts with /" let `/\evil.com` through,
 * which the router treats like `//evil.com` and opens as another site.
 */
const RETURN_ROOTS = ["/book", "/booking", "/me/games", "/me/profile", "/me/settings", "/open-play", "/events", "/team-invite", "/clubs", "/coaching"];
const PATH_CHARS = /^\/[A-Za-z0-9_/-]*$/;
const QUERY_CHARS = /^[A-Za-z0-9_\-=&%.:+]*$/;
export const safeNext = (value) => {
  if (typeof value !== "string" || value.length > 1000) return "/me/games"; // the API's limit (BUG-032)
  const [path, query = "", extra] = value.split("?");
  const ok =
    extra === undefined &&
    PATH_CHARS.test(path) &&
    !path.includes("//") &&
    RETURN_ROOTS.some((root) => path === root || path.startsWith(`${root}/`)) &&
    QUERY_CHARS.test(query);
  return ok ? value : "/me/games";
};
