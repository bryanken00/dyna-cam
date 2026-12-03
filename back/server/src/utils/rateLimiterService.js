/**
 * Rate Limiter Service
 *
 * Production-ready rate limiting using rate-limiter-flexible.
 * Counts live in memory (one API process) or in MySQL (CR-055: shared by every
 * API process — production uses `mysql`; the unused Redis option is gone).
 *
 * Features:
 * - Multiple limit profiles (API, Auth, Upload, etc.)
 * - Configurable via environment variables
 * - MySQL store (`rate_limits`, migration 060) with an in-memory insurance limiter:
 *   if MySQL fails, counting goes on in memory
 * - Block duration for repeated violations
 * - Atomic operations (no race conditions)
 *
 * Environment Variables:
 * - RATE_LIMIT_STORE: 'memory' | 'mysql' (default: 'memory'; production: 'mysql')
 * - RATE_LIMIT_KEY_PREFIX: Key prefix for rate limit keys (default: 'rl')
 *
 * Profile-specific overrides (optional):
 * - RATE_LIMIT_API_POINTS: Max requests for API limiter
 * - RATE_LIMIT_API_DURATION: Window duration in seconds for API limiter
 * - RATE_LIMIT_AUTH_POINTS: Max requests for Auth limiter
 * - RATE_LIMIT_AUTH_DURATION: Window duration in seconds for Auth limiter
 */

import net from "node:net";
import { BurstyRateLimiter, RateLimiterMemory, RateLimiterMySQL } from "rate-limiter-flexible";
import { logger } from "../../config/logger.js";

// A RATE_LIMIT_* value that is not a whole number >= 0 falls back to the default:
// rate-limiter-flexible 10+ throws on a NaN `points`/`duration` instead of
// quietly defaulting it, which would turn every request on that route into a 429.
function envInt(name, fallback) {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

/**
 * Rate limit profiles configuration
 * Each profile defines limits for different use cases
 */
const PROFILES = {
  // General API requests
  api: {
    points: envInt("RATE_LIMIT_API_POINTS", 100),
    duration: envInt("RATE_LIMIT_API_DURATION", 900), // 15 minutes
    blockDuration: envInt("RATE_LIMIT_API_BLOCK", 0), // No block by default
    keyPrefix: "api",
  },

  // Authentication endpoints (login, register)
  auth: {
    points: envInt("RATE_LIMIT_AUTH_POINTS", 10),
    duration: envInt("RATE_LIMIT_AUTH_DURATION", 900), // 15 minutes
    blockDuration: envInt("RATE_LIMIT_AUTH_BLOCK", 900), // Block for 15 min after limit
    keyPrefix: "auth",
  },

  // File uploads
  upload: {
    points: envInt("RATE_LIMIT_UPLOAD_POINTS", 20),
    duration: envInt("RATE_LIMIT_UPLOAD_DURATION", 3600), // 1 hour
    blockDuration: envInt("RATE_LIMIT_UPLOAD_BLOCK", 0),
    keyPrefix: "upload",
  },

  // Password reset
  passwordReset: {
    points: envInt("RATE_LIMIT_PWRESET_POINTS", 3),
    duration: envInt("RATE_LIMIT_PWRESET_DURATION", 3600), // 1 hour
    blockDuration: envInt("RATE_LIMIT_PWRESET_BLOCK", 3600), // Block for 1 hour
    keyPrefix: "pwreset",
  },

  // CSRF token requests
  csrf: {
    points: envInt("RATE_LIMIT_CSRF_POINTS", 30),
    duration: envInt("RATE_LIMIT_CSRF_DURATION", 900), // 15 minutes
    blockDuration: envInt("RATE_LIMIT_CSRF_BLOCK", 0),
    keyPrefix: "csrf",
  },

  // Strict limiter for sensitive operations
  strict: {
    points: envInt("RATE_LIMIT_STRICT_POINTS", 5),
    duration: envInt("RATE_LIMIT_STRICT_DURATION", 3600), // 1 hour
    blockDuration: envInt("RATE_LIMIT_STRICT_BLOCK", 7200), // Block for 2 hours
    keyPrefix: "strict",
  },
};

/**
 * Store instances cache
 * Prevents creating multiple instances for the same profile
 */
const limiters = new Map();

/**
 * The API's Database (config/database.js), for the MySQL store — set by
 * initMySQLPool() once the pool is up (server/bin/www.js).
 */
let mysqlDatabase = null;

/**
 * Get the configured store type
 * @returns {'memory' | 'mysql'}
 */
function getStoreType() {
  return process.env.RATE_LIMIT_STORE || "memory";
}

/**
 * Get the key prefix for rate limit keys
 * @returns {string}
 */
function getKeyPrefix() {
  return process.env.RATE_LIMIT_KEY_PREFIX || "rl";
}

/**
 * Give the MySQL store the API's database (CR-055). Call it once the pool is
 * initialised (server/bin/www.js, before listening). Until then a `mysql`
 * limiter isn't made: requests are counted in memory and the limiter is made
 * again on the next request.
 * @param {import("../../config/database.js").default} database
 */
function initMySQLPool(database) {
  mysqlDatabase = database || null;
}

/**
 * rate-limiter-flexible talks to MySQL through mysql2's callback pool — the one
 * under mysql2/promise's pool (`pool.pool`), never the promise wrapper.
 * @returns {Object|null}
 */
function mysqlStoreClient() {
  return mysqlDatabase?.pool?.pool ?? null;
}

/**
 * Create a rate limiter instance for a specific profile
 *
 * @param {string} profileName - Name of the profile (api, auth, upload, etc.)
 * @param {Object} options - Override options
 * @returns {Object} Rate limiter instance (await-able like before)
 */
function createLimiter(profileName, options = {}) {
  const cacheKey = `${profileName}-${JSON.stringify(options)}`;

  if (limiters.has(cacheKey)) {
    return limiters.get(cacheKey);
  }

  const profile = PROFILES[profileName];
  if (!profile) {
    throw new Error(`Unknown rate limit profile: ${profileName}`);
  }

  const config = {
    points: options.points ?? profile.points,
    duration: options.duration ?? profile.duration,
    blockDuration: options.blockDuration ?? profile.blockDuration,
    keyPrefix: `${getKeyPrefix()}:${options.keyPrefix || profile.keyPrefix}`,
  };

  let limiter;
  const storeType = getStoreType();
  try {
    switch (storeType) {
      case "mysql": {
        const client = mysqlStoreClient();
        if (!client) {
          // The pool isn't up yet: count this one in memory, don't keep the limiter
          logger.warn(`Rate limiter ${profileName}: MySQL not ready yet, counting in memory`);
          const stopgap = new RateLimiterMemory(config);
          stopgap.notKept = true; // middlewares/rateLimiter.js asks again next time
          return stopgap;
        }
        // CR-055: shared by every API process. The table comes from migration 060
        // (tableCreated), so the API needs no CREATE right; expired rows are cleared hourly.
        limiter = new RateLimiterMySQL({
          storeClient: client,
          storeType: "pool",
          dbName: process.env.DB_DATABASE,
          tableName: "rate_limits",
          tableCreated: true,
          clearExpiredByTimeout: true,
          ...config,
          insuranceLimiter: new RateLimiterMemory({
            ...config,
            keyPrefix: `${config.keyPrefix}:insurance`,
          }),
        });
        logger.debug(`Rate limiter created: ${profileName} (MySQL)`, config);
        break;
      }

      default: {
        limiter = new RateLimiterMemory(config);
        logger.debug(`Rate limiter created: ${profileName} (Memory)`, config);
      }
    }
  } catch (error) {
    logger.error(`Failed to create ${storeType} rate limiter, using memory`, {
      profile: profileName,
      error: error.message,
    });
    limiter = new RateLimiterMemory(config);
  }

  limiters.set(cacheKey, limiter);
  return limiter;
}

/**
 * Create a bursty rate limiter that allows short bursts
 *
 * @param {string} profileName - Base profile name
 * @param {number} burstPoints - Additional burst allowance
 * @param {number} burstDuration - Burst window duration in seconds
 * @returns {Promise<Object>} Bursty rate limiter
 */
async function createBurstyLimiter(profileName, burstPoints = 5, burstDuration = 10) {
  const baseLimiter = await createLimiter(profileName);
  const burstLimiter = new RateLimiterMemory({
    points: burstPoints,
    duration: burstDuration,
    keyPrefix: `${getKeyPrefix()}:burst:${profileName}`,
  });

  return new BurstyRateLimiter(baseLimiter, burstLimiter);
}

/**
 * BUG-043: the address a rate limit counts. IPv4 as is (also when written as
 * `::ffff:1.2.3.4`); IPv6 grouped by its /64 — one home or phone connection gets
 * a whole /64 and can pick a new address for every request.
 *
 * @param {string} ip
 * @returns {string}
 */
export function ipKey(ip) {
  if (!ip) return "unknown";
  let address = String(ip).trim().split("%")[0]; // drop an IPv6 zone ("fe80::1%eth0")
  const v4 = address.toLowerCase().startsWith("::ffff:") ? address.slice(7) : "";
  if (net.isIPv4(v4)) return v4;
  if (!net.isIPv6(address)) return address;

  // Expand "::" and an embedded IPv4 tail, then keep the first four groups
  if (address.includes(".")) {
    const tail = address.slice(address.lastIndexOf(":") + 1);
    const [a, b, c, d] = tail.split(".").map(Number);
    address = `${address.slice(0, address.lastIndexOf(":") + 1)}${((a << 8) | b).toString(16)}:${(
      (c << 8) |
      d
    ).toString(16)}`;
  }
  const [head, rest] = address.split("::");
  const headGroups = head ? head.split(":") : [];
  const restGroups = rest === undefined ? [] : rest ? rest.split(":") : [];
  const missing = 8 - headGroups.length - restGroups.length;
  const groups = [...headGroups, ...Array(rest === undefined ? 0 : missing).fill("0"), ...restGroups];
  return `${groups
    .slice(0, 4)
    .map((group) => parseInt(group || "0", 16).toString(16))
    .join(":")}::/64`;
}

/**
 * The client a rate limit counts: Express's `req.ip` only (it follows the
 * `trust proxy` setting — BUG-043: never the raw X-Forwarded-For / X-Real-IP
 * headers, which a client can write), IPv6 grouped by /64.
 *
 * @param {Object} req - Express request object
 * @returns {string}
 */
function getClientKey(req) {
  return ipKey(req.ip || req.socket?.remoteAddress);
}

/**
 * Consume a point from the rate limiter
 *
 * @param {string} profileName - Profile to use
 * @param {string} key - Client identifier
 * @param {number} points - Points to consume (default: 1)
 * @returns {Promise<Object>} Rate limiter result
 */
async function consume(profileName, key, points = 1) {
  const limiter = await createLimiter(profileName);
  return limiter.consume(key, points);
}

/**
 * Get current rate limit status without consuming
 *
 * @param {string} profileName - Profile to use
 * @param {string} key - Client identifier
 * @returns {Promise<Object|null>} Rate limiter result or null
 */
async function get(profileName, key) {
  const limiter = await createLimiter(profileName);
  return limiter.get(key);
}

/**
 * Reset rate limit for a specific key
 *
 * @param {string} profileName - Profile to use
 * @param {string} key - Client identifier
 * @returns {Promise<boolean>} Success status
 */
async function reset(profileName, key) {
  const limiter = await createLimiter(profileName);
  return limiter.delete(key);
}

/**
 * Block a key for a specified duration
 *
 * @param {string} profileName - Profile to use
 * @param {string} key - Client identifier
 * @param {number} durationSeconds - Block duration in seconds
 * @returns {Promise<Object>} Rate limiter result
 */
async function block(profileName, key, durationSeconds) {
  const limiter = await createLimiter(profileName);
  return limiter.block(key, durationSeconds);
}

/**
 * Penalty - consume extra points as punishment
 *
 * @param {string} profileName - Profile to use
 * @param {string} key - Client identifier
 * @param {number} points - Penalty points
 * @returns {Promise<Object>} Rate limiter result
 */
async function penalty(profileName, key, points) {
  const limiter = await createLimiter(profileName);
  return limiter.penalty(key, points);
}

/**
 * Reward - give back points (e.g., after successful action)
 *
 * @param {string} profileName - Profile to use
 * @param {string} key - Client identifier
 * @param {number} points - Reward points
 * @returns {Promise<Object>} Rate limiter result
 */
async function reward(profileName, key, points) {
  const limiter = await createLimiter(profileName);
  return limiter.reward(key, points);
}

/**
 * Forget every limiter. Call this during graceful shutdown (the MySQL store
 * uses the API's own pool, which config/database.js closes).
 */
function close() {
  limiters.clear();
  mysqlDatabase = null;
  return Promise.resolve();
}

/**
 * Get all available profiles
 * @returns {Object} Profile configurations
 */
function getProfiles() {
  return { ...PROFILES };
}

/**
 * Get rate limiter statistics (for monitoring)
 * @returns {Object} Statistics
 */
function getStats() {
  return {
    storeType: getStoreType(),
    keyPrefix: getKeyPrefix(),
    profiles: Object.keys(PROFILES),
    activeLimiters: limiters.size,
    mysqlReady: Boolean(mysqlStoreClient()),
  };
}

export {
  block,
  close,
  consume,
  createBurstyLimiter,
  createLimiter,
  get,
  getClientKey,
  getProfiles,
  getStats,
  initMySQLPool,
  penalty,
  PROFILES,
  reset,
  reward,
};

export default {
  createLimiter,
  createBurstyLimiter,
  getClientKey,
  consume,
  get,
  reset,
  block,
  penalty,
  reward,
  close,
  getProfiles,
  getStats,
  initMySQLPool,
  PROFILES,
};
