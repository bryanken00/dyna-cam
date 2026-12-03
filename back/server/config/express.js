import "dotenv/config";

import cookieParser from "cookie-parser";
import express, { json, urlencoded } from "express";
import morgan from "morgan";
import passport from "passport";
import compression from 'compression';
import api from "../src/index.js";
import { csrfErrorHandler } from "../src/middlewares/csrf.middleware.js"; // CSRF error handler
import configureJwtPassport from "../src/middlewares/passport.jwt.config.js"; // your passport JWT configuration
import { responseWrapper } from "../src/middlewares/wrapResponses.js"; // your custom response wrapper
import { requestIdMiddleware } from "../src/middlewares/requestId.middleware.js"; // Request ID tracking
import { requireSignedUpload } from "../src/middlewares/signedUpload.middleware.js"; // Signed links for uploads
import {
  sanitizeMiddleware,
  securityHeaders,
} from "../src/utils/security.js"; // your CSP nonce middleware
import APIError, { ERROR_CODES } from "../src/utils/APIError.js"; // your custom error class
import { error } from "../src/utils/responses.js"; // your custom error handling function
import Database from "./database.js";
import { httpLogger, logger, maskSensitiveData } from "./logger.js"; // your winston logger setup
import { redactSecrets, scrubUrl } from "../src/utils/redact.js";
import { loggerMiddleware } from "../src/middlewares/logger.middleware.js"; // Global logger middleware
import { accessLog } from "../src/middlewares/accessLog.middleware.js"; // CR-055: JSON access log
import { requestContext } from "../src/utils/requestContext.js"; // CR-055: IDs on every log line
import { alertApiError } from "../src/utils/errorAlerts.js"; // CR-055: 5xx → Discord
import { jobHealth } from "../src/utils/jobRunner.js"; // CR-055: jobs on /health
import { trustProxySetting } from "../src/utils/trustProxy.js";

const app = express();
// Which proxies may tell Express the client's address (X-Forwarded-For) — BUG-043.
// req.ip is what every rate limit, audit row and login log counts, so a proxy we don't
// have must never be trusted: with `certPath` the API serves HTTPS itself and a client
// could otherwise write its own X-Forwarded-For.
app.set("trust proxy", trustProxySetting(process.env));

// Initialize database instance (single source of truth)
const db = new Database();




if (process.env.NODE_ENV === "development") {
  // 1. Log all HTTP requests to the terminal (or a general Winston transport)
  app.use(morgan("dev")); // 'dev' format is concise for terminal
} else {
  // 2. CR-055: one JSON access-log line per request through the logger (requestId,
  // companyId, accountId / playerId, venueId; URL via scrubUrl — BUG-046)
  app.use(accessLog);
}

// cors origins
const origins = [
  ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : []),
  ...(process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(",")
    : []),
];
const options = {
  isDevelopment: process.env.NODE_ENV === "development",
  allowedOrigins: [...new Set(origins)],
  enableRateLimit: true,
  enableCSP: false,
};
// Apply security headers
app.use(...securityHeaders(options));

// Generate unique request ID for tracing (must be early in the chain)
app.use(requestIdMiddleware);
// CR-055: every line logged during the request carries its IDs (utils/requestContext.js)
app.use(requestContext);

// Enhanced bot protection with blocking
app.use((req, res, next) => {
  const userAgent = req.get("User-Agent") || "";

  // Whitelist of legitimate bots
  const legitimateBots = [
    "Googlebot",
    "Bingbot",
    "Slackbot",
    "DuckDuckBot",
    "Baiduspider",
    "YandexBot",
    "facebookexternalhit",
  ];

  // Check if it's a bot
  const isBot =
    userAgent.toLowerCase().includes("bot") ||
    userAgent.toLowerCase().includes("crawler") ||
    userAgent.toLowerCase().includes("spider") ||
    userAgent.toLowerCase().includes("scraper");

  // Check if it's a legitimate bot
  // CR-058: the link-preview pages (/api/v1/og/…) exist for crawlers — Twitterbot,
  // TelegramBot, Discordbot, LinkedInBot, Facebot… — so any bot may read them
  const isLegitimateBot =
    legitimateBots.some((bot) => userAgent.includes(bot)) || req.path.startsWith("/api/v1/og/");

  // Block suspicious bots
  if (isBot && !isLegitimateBot) {
    logger.warn(`Blocked suspicious bot from ${req.ip}`, {
      userAgent: userAgent,
      method: req.method,
      url: scrubUrl(req.originalUrl),
    });

    return res.status(403).json({
      success: false,
      message: "Access denied",
      code: "BOT_BLOCKED",
    });
  }

  // Block requests with no user agent (often malicious)
  if (!userAgent || userAgent.trim().length === 0) {
    logger.warn(`Blocked request with no User-Agent from ${req.ip}`, {
      method: req.method,
      url: scrubUrl(req.originalUrl),
    });

    return res.status(403).json({
      success: false,
      message: "Access denied",
      code: "NO_USER_AGENT",
    });
  }

  next();
});

// Set EJS as view engine (if any rendering is needed)
app.set("view engine", "ejs");

// Customize JSON.stringify behavior for all responses
app.set("json replacer", (key, value) => {
  if (typeof value === "string" && value.includes("public\\")) {
    return value.replace(/\\/g, "/");
  }

  return value;
});

// Parse incoming JSON and URL-encoded data (with increased size limit)
app.use(json({ limit: "2mb" }));
app.use(urlencoded({ limit: "2mb", extended: true }));

// Parse cookies (required for CSRF protection)
app.use(cookieParser());

// Apply response compression
app.use(compression())

// Apply input sanitization middleware (XSS, injection prevention)
// This runs AFTER body parsing to sanitize all incoming data
app.use(sanitizeMiddleware);
// CR-055: back in the request's log context (the body parsers call next() from a stream event)
app.use(requestContext);

// Serve uploaded files — only through a signed, unexpired link (see
// utils/file/signedUrl.js). Nothing else under /public is served.
app.use(
  "/public/uploads",
  requireSignedUpload,
  express.static("public/uploads", { index: false })
);

// Misc server settings
// Pretty-print JSON only in development — in production it just inflates
// payload size and CPU for every response.
if (process.env.NODE_ENV === "development") {
  app.set("json spaces", 2);
}
app.set("case sensitive routing", false);
app.set("strict routing", true);
app.set("x-powered-by", false);

// Initialize Passport and configure JWT strategy
app.use(passport.initialize());
configureJwtPassport(db);

// Add custom audit logger middleware
app.use(responseWrapper);

// Attach DevLogger globally to all requests
app.use(loggerMiddleware);

//Routes
app.use((req, res, next) => {
  req.db = db;

  next();
});

// Health check — used by orchestrators/load balancers. No auth, no CSRF.
// The rate limiter already whitelists paths ending in /health, /ready, /live.
// CR-055: also each background job's last success (job_runs, shared by every API process);
// a job not done for 5× its interval makes it `degraded` (503) for the uptime monitor.
app.get("/health", async (req, res) => {
  const dbHealthy = await db.healthCheck().catch(() => false);
  const jobs = dbHealthy ? await jobHealth(db).catch(() => null) : null;
  const jobsHealthy = jobs !== null && Object.values(jobs).every((job) => job.ok);
  const healthy = dbHealthy && jobsHealthy;
  return res.status(healthy ? 200 : 503).json({
    status: healthy ? "ok" : "degraded",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    checks: { database: dbHealthy ? "up" : "down", jobs: jobsHealthy ? "up" : "down" },
    jobs: jobs || {},
  });
});

app.use(api);

// CSRF Error Handler - Must be before global error handlers
app.use(csrfErrorHandler);

// Global Error Handler for non-APIError instances (fallback)
app.use((err, req, res, next) => {
  const sensitiveFields = [
    "password",
    "oldPassword",
    "newPassword",
    "pin",
    "email",
  ];

  // BUG-001: camera/stream addresses masked, keys and codes dropped, then the old mask
  const maskedBody = req.body
    ? maskSensitiveData(redactSecrets(req.body), sensitiveFields)
    : {};
  const maskedQuery = req.query
    ? maskSensitiveData(redactSecrets(req.query), sensitiveFields)
    : {};
  const maskedParams = req.params
    ? maskSensitiveData(redactSecrets(req.params), sensitiveFields)
    : {};

  // Log the full error details using Winston

  // CR-055: a request the body parser refused (malformed JSON 400, too large 413, bad
  // charset 415) is the client's error — answer it as one; never a 5xx or an alert
  const clientStatus = Number(err?.status ?? err?.statusCode);
  if (!(err instanceof APIError) && err?.type && clientStatus >= 400 && clientStatus < 500) {
    return next(
      new APIError(
        err.expose ? err.message : "The request couldn't be read",
        clientStatus,
        ERROR_CODES.VALIDATION_FAILED,
        true
      )
    );
  }

  // Check if the error is an APIError (you created this class for controlled errors)
  if (!(err instanceof APIError)) {
    // In development, pass the original error
    const msg =
      process.env.NODE_ENV === "development"
        ? err.message
        : "Internal Server Error";

    httpLogger.error(msg, {
      requestId: req.requestId,
      message: err.message,
      stack: err.stack,
      method: req.method,
      url: scrubUrl(req.originalUrl),
      body: maskedBody, // Be cautious about logging sensitive data in production
      query: maskedQuery,
      params: maskedParams,
    });

    // Log the full error in development for debugging
    if (process.env.NODE_ENV === "development") {
      console.error("=== FULL ERROR DETAILS ===");
      console.error("Error:", err);
      console.error("Stack:", err.stack);
      console.error("==========================");
    }

    const apiError = new APIError(msg, 500);
    apiError.original = err; // CR-055: the alert names the real error, not "Internal Server Error"
    return next(apiError); // Re-throw as an APIError
  }

  // If the error is an instance of APIError, proceed to the next handler
  return next(err);
});

// 404 error handler (API not found)
app.use((req, res, next) => {
  const err = new APIError("API not found", 404);
  return next(err);
});

// Final error handler to format the response to the client
// IMPORTANT: Must have 4 parameters (err, req, res, next) for Express to recognize it as an error handler
app.use((err, req, res, _next) => {
  // Default to 500 if status is not set
  let statusCode = err.status || 500;

  // In production: show 4xx error messages (client errors), hide 5xx messages (server errors)
  // In development: always show the actual error message
  let message;
  if (process.env.NODE_ENV === "production") {
    // For 4xx errors (client errors), show the actual message
    // For 5xx errors (server errors), hide the details unless isPublic is true
    if (statusCode >= 400 && statusCode < 500) {
      message = err.message || "Bad Request";
    } else {
      message = err.isPublic ? err.message : "An unexpected error occurred";
    }
  } else {
    message = err.message || "An unexpected error occurred";
  }

  // Handle duplicate key errors specifically
  if (err.message && err.message.includes("Duplicate")) {
    statusCode = 409;
    if (process.env.NODE_ENV === "production") {
      message =
        "A unique constraint violation occurred. Please check the input.";
    }
  }

  // Log APIError instances to files as well
  // Only log errors (status >= 500) to error log, 4xx are client errors
  if (statusCode >= 500) {
    logger.error("API Error (5xx)", {
      requestId: req.requestId,
      message: (err.original || err).message,
      statusCode,
      stack: (err.original || err).stack,
      method: req.method,
      url: scrubUrl(req.originalUrl),
      ip: req.ip,
      userAgent: req.get("User-Agent"),
    });
    // CR-055: a Discord alert (scrubbed, at most one per kind per 10 minutes; never awaited)
    alertApiError(req, err.original || err, statusCode);
  } else if (statusCode >= 400) {
    // Log 4xx client errors to combined log (info level)
    logger.info("API Error (4xx)", {
      requestId: req.requestId,
      message: err.message,
      statusCode,
      method: req.method,
      url: scrubUrl(req.originalUrl),
      ip: req.ip,
    });
  }

  return error(
    res,
    message,
    process.env.NODE_ENV === "development" ? err.stack : {},
    statusCode,
    err.code || 'INTERNAL_ERROR' // Include error code
  );
});

// Export both app and database instance
export default app;
export { db };
