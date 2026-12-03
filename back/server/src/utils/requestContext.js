import { AsyncLocalStorage } from "node:async_hooks";

/**
 * CR-055: who a log line is about. Every line logged while a request (or a
 * background job) runs gets its request ID and — once the auth middleware has
 * run — the caller's company, account or player, and the box's venue, without
 * passing anything around (config/logger.js reads `logContext()`).
 *
 * The store holds the request itself and is read when a line is written, so a
 * field set later in the chain (req.user after the JWT check, req.device after
 * the box's token) shows up on every line after that.
 */
const storage = new AsyncLocalStorage();

/** The IDs worth searching by, from a request. Undefined ones are left out. */
export const contextFromRequest = (req) => {
  if (!req) return {};
  const fields = {
    requestId: req.requestId,
    companyId: req.user?.companyId,
    accountId: req.user?.accountId,
    platformAdminId: req.platformAdmin?.platformAdminId,
    playerId: req.player?.playerId,
    venueId: req.device?.venueId || req.pairedApp?.venueId,
    deviceId: req.device?.deviceId,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value));
};

/**
 * Express middleware: run the rest of the chain inside this request's context.
 * Mounted twice in config/express.js — early, and again after the body parsers
 * (a stream's `end` event, where they call next(), doesn't carry the context).
 * Both times it is the same store, so nothing is lost.
 */
export const requestContext = (req, res, next) => {
  if (!req.logStore) req.logStore = { req };
  storage.run(req.logStore, next);
};

/**
 * Run `fn` as a background job: its lines carry `job: <name>`.
 * @template T
 * @param {string} job
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export const runWithJobContext = (job, fn) => storage.run({ job }, fn);

/** The context of whatever is running now: a request's IDs, a job's name, or {}. */
export const logContext = () => {
  const store = storage.getStore();
  if (!store) return {};
  if (store.req) return contextFromRequest(store.req);
  return store.job ? { job: store.job } : {};
};
