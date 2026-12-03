/**
 * CR-054 / BUG-041: refuse to start a real server in development mode. Outside
 * production the CSRF check is relaxed, internal error messages reach clients and
 * a missing DEVICE_SECRET_KEY falls back to a non-secret key — none of which may
 * happen on a public address.
 *
 * "A real server" = APP_URL is https://. A dev or staging server that really
 * wants development mode on https sets ALLOW_NON_PRODUCTION=1 in its .env.
 *
 * @param {NodeJS.ProcessEnv} env
 * @returns {string|null} why the API must not start, or null
 */
export const productionModeProblem = (env = process.env) => {
  const appUrl = String(env.APP_URL || "")
    .trim()
    .toLowerCase();
  if (!appUrl.startsWith("https://")) return null;
  if (env.NODE_ENV === "production") return null;
  if (env.ALLOW_NON_PRODUCTION === "1") return null;
  return (
    `NODE_ENV is "${env.NODE_ENV || ""}" but APP_URL is ${env.APP_URL} — a public server must run ` +
    "with NODE_ENV=production (set it in back/.env). A dev or staging server that needs " +
    "development mode sets ALLOW_NON_PRODUCTION=1."
  );
};
