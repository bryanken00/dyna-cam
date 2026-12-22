import debugLib from "debug";
import fs from "fs";
import http from "http";
import https from "https";
import os from "os";
import path from "path";
import app, { db } from "../config/express.js";
import { logger } from "../config/logger.js";
import { scheduleIdempotencyCleanup } from "../src/middlewares/idempotency.middleware.js";
import { scheduleClipMaintenance } from "../src/jobs/clipMaintenance.js";
import { scheduleDriveJobs } from "../src/jobs/driveJobs.js";
import { scheduleVenueAlerts } from "../src/jobs/venueAlerts.js";
import { scheduleBookingMaintenance } from "../src/jobs/bookingMaintenance.js";
import { schedulePayoutStatements } from "../src/jobs/payoutStatements.js";
import {
  close as closeRateLimiter,
  initMySQLPool as initRateLimiterStore,
} from "../src/utils/rateLimiterService.js";
import { productionModeProblem } from "../src/utils/startupGuard.js";
import { alertError, errorKind } from "../src/utils/errorAlerts.js";

const debug = debugLib("wb:server");

/**
 * Startup health checks - verify critical dependencies before accepting traffic
 */
async function startupHealthChecks() {
  logger.info("Running startup health checks...");

  const checks = [];

  // 0. CR-054: never development mode on a public (https) address
  checks.push({
    name: "Production mode",
    check: () => {
      const problem = productionModeProblem(process.env);
      if (problem) throw new Error(problem);
    },
  });

  // 1. Database connectivity check
  checks.push({
    name: "Database",
    check: async () => {
      // Initialize database connection pool first
      await db.initialize();

      // Then verify connectivity
      const isHealthy = await db.healthCheck();
      if (!isHealthy) {
        throw new Error("Database health check failed");
      }
      logger.info("✓ Database connectivity verified");
    },
  });

  // 2. JWT keys check
  checks.push({
    name: "JWT Keys",
    check: async () => {
      const privateKeyPath = path.resolve(`${process.env.jwtAuthPrivatePath}`);
      const publicKeyPath = path.resolve(`${process.env.jwtAuthPublicPath}`);

      if (!fs.existsSync(privateKeyPath)) {
        throw new Error(`JWT private key not found at ${privateKeyPath}`);
      }
      if (!fs.existsSync(publicKeyPath)) {
        throw new Error(`JWT public key not found at ${publicKeyPath}`);
      }

      logger.info("✓ JWT keys verified");
    },
  });

  // 3. Required directories check
  checks.push({
    name: "Required Directories",
    check: async () => {
      const dirs = ["./logs", "./public", "./public/uploads"];

      for (const dir of dirs) {
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
          logger.info(`Created directory: ${dir}`);
        }
      }

      logger.info("✓ Required directories verified");
    },
  });

  // Execute all checks
  for (const { name, check } of checks) {
    try {
      await check();
    } catch (error) {
      logger.error(`FATAL: ${name} check failed`, {
        error: error.message,
        stack: error.stack,
      });
      console.error(`\n❌ STARTUP FAILED: ${name} check failed`);
      console.error(`   ${error.message}\n`);
      process.exit(1);
    }
  }

  logger.info("All startup health checks passed ✓");
}

/**
 * Get port from environment and store in Express.
 */

const port = normalizePort(process.env.PORT || 4021);
app.set("port", port);
/**
 * Create HTTP server.
 */

let server;

// Set once the server starts; a no-op until then so shutdown can always call it
let stopIdempotencyCleanup = () => {};
let stopClipMaintenance = () => {};
let stopDriveJobs = () => {};
let stopVenueAlerts = () => {};
let stopBookingMaintenance = () => {};
let stopPayoutStatements = () => {};

/**
 * Create HTTPS server.
 */
if (process.env.certPath) {
  const privateKeys = fs.readFileSync(path.resolve(`${process.env.certPath}/privkey.pem`), "utf8");
  const cert = fs.readFileSync(path.resolve(`${process.env.certPath}/cert.pem`), "utf8");
  const ca = fs.readFileSync(path.resolve(`${process.env.certPath}/chain.pem`), "utf8");
  server = https.createServer({ key: privateKeys, cert: cert, ca: ca }, app);
} else {
  server = http.createServer(app);
}

/**
 * Configure server security and resilience settings
 */
// Set timeout for incoming requests (2 minutes)
server.timeout = 120000; // 120 seconds

// Set keep-alive timeout (slightly higher than timeout)
server.keepAliveTimeout = 125000; // 125 seconds

// Set headers timeout (must be higher than keepAliveTimeout)
server.headersTimeout = 130000; // 130 seconds

// Set max connections limit to prevent resource exhaustion
server.maxConnections = 1000;

/**
 * Graceful shutdown handler
 */
async function gracefulShutdown(signal) {
  logger.info(`${signal} signal received: initiating graceful shutdown`);

  // Stop background jobs before the database pool closes
  stopIdempotencyCleanup();
  stopClipMaintenance();
  stopDriveJobs();
  stopVenueAlerts();
  stopBookingMaintenance();
  stopPayoutStatements();

  // Stop accepting new connections
  server.close(() => {
    logger.info("HTTP server closed - no longer accepting connections");
  });

  try {
    // Give in-flight requests time to complete (max 30 seconds)
    const shutdownTimeout = setTimeout(() => {
      logger.warn("Shutdown timeout exceeded - forcing exit");
      process.exit(1);
    }, 30000);

    // Close resources in order
    const shutdownTasks = [];

    // 1. Close database connections
    shutdownTasks.push(
      db
        .close()
        .then(() => logger.info("✓ Database connections closed"))
        .catch((err) => logger.error("Database close error", err))
    );

    // 2. Forget the rate limiters (the MySQL store shares the pool closed above)
    shutdownTasks.push(
      closeRateLimiter()
        .then(() => logger.info("✓ Rate limiter connections closed"))
        .catch((err) => logger.error("Rate limiter close error", err))
    );

    await Promise.all(shutdownTasks);

    clearTimeout(shutdownTimeout);
    logger.info("Graceful shutdown completed successfully");
    process.exit(0);
  } catch (error) {
    logger.error("Error during graceful shutdown", {
      error: error.message,
      stack: error.stack,
    });
    process.exit(1);
  }
}

process.once("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.once("SIGINT", () => gracefulShutdown("SIGINT"));

/**
 * CR-055: a crash is also a Discord alert — given up to 3 seconds to go out
 * before the process exits (pm2 restarts it).
 */
function exitAfterAlert(title, error) {
  const exit = setTimeout(() => process.exit(1), 3000);
  exit.unref();
  alertError({
    kind: errorKind("crash", title, error?.message),
    title: `API crashed: ${title}`,
    message: `${error?.name || "Error"}: ${error?.message || String(error)}`,
  }).finally(() => process.exit(1));
}

process.once("uncaughtException", (error) => {
  console.error("FATAL: Uncaught Exception:", error);
  logger.error("Uncaught Exception", { error: error.message, stack: error.stack });
  exitAfterAlert("uncaught exception", error);
});

process.once("unhandledRejection", (reason, promise) => {
  console.error("FATAL: Unhandled Promise Rejection:", reason);
  logger.error("Unhandled Rejection", { reason, promise });
  exitAfterAlert("unhandled rejection", reason);
});
/**
 * Normalize a port into a number, string, or false.
 */

function normalizePort(val) {
  const port = parseInt(val, 10);

  if (isNaN(port)) {
    // named pipe
    return val;
  }

  if (port >= 0) {
    // port number
    return port;
  }

  return false;
}

/**
 * Event listener for HTTP server "error" event.
 */

function onError(error) {
  if (error.syscall !== "listen") {
    throw error;
  }

  const bind = typeof port === "string" ? `Pipe ${port}` : `Port ${port}`;

  // handle specific listen errors with friendly messages
  switch (error.code) {
    case "EACCES":
      console.error(`${bind} requires elevated privileges`);
      process.exit(1);
    case "EADDRINUSE":
      console.error(`${bind} is already in use`);
      process.exit(1);
    default:
      throw error;
  }
}

/**
 * Event listener for HTTP server "listening" event.
 */

function onListening() {
  const addr = server.address();
  const bind = typeof addr === "string" ? `pipe ${addr}` : `port ${addr.port}`;
  debug(`Listening on ${bind}`);

  let address;
  const interfaces = os.networkInterfaces();
  for (const devName in interfaces) {
    const iface = interfaces[devName];

    for (let i = 0; i < iface.length; i++) {
      const alias = iface[i];
      if (alias.family === "IPv4" && alias.address !== "127.0.0.1" && !alias.internal)
        address = alias.address;
    }
  }

  console.log("\x1b[33m");
  console.log("---------------------------");
  console.log("✓ SERVER READY");
  console.log(`Address: ${address || "localhost"}`);
  console.log(`Port: ${addr.port}`);
  console.log(`Environment: ${process.env.NODE_ENV || "development"}`);
  console.log("---------------------------");
  console.log("\x1b[0m");
}

/**
 * Start the server after passing all health checks
 */
(async () => {
  try {
    // Run startup health checks first
    await startupHealthChecks();

    // Database is already initialized and attached to req.db in express.js
    // No need for app.locals.db

    // Purge expired idempotency keys now and then hourly
    stopIdempotencyCleanup = scheduleIdempotencyCleanup(db);

    // Expire old clips (and delete their files), fail clips no recorder picked up — every 10 min
    stopClipMaintenance = scheduleClipMaintenance(db);

    // Google Drive, every 30 s: CR-018 Drive-link emails, CR-017 moving expired
    // videos' Drive copies to the trash (CR-040: the box uploads, never the API)
    stopDriveJobs = scheduleDriveJobs(db);

    // CR-008: box offline / camera down / disk / clock / backlog → Discord + email — every minute
    stopVenueAlerts = scheduleVenueAlerts(db);

    // PLAN-003: expire unpaid holds, mark no-shows, mark played bookings — every minute
    stopBookingMaintenance = scheduleBookingMaintenance(db);

    // PLAN-015: last month's payout statements, from the 2nd at 02:00 — checked every 15 min
    stopPayoutStatements = schedulePayoutStatements(db);

    // CR-055: RATE_LIMIT_STORE=mysql counts in the shared `rate_limits` table (before any request)
    initRateLimiterStore(db);
    logger.info(`Rate limits counted in ${process.env.RATE_LIMIT_STORE === "mysql" ? "MySQL (shared)" : "memory (this process only)"}`);

    // Start listening only after health checks pass
    server.listen(port);
    server.on("error", onError);
    server.on("listening", onListening);
  } catch (error) {
    logger.error("Server startup failed", {
      error: error.message,
      stack: error.stack,
    });
    console.error("\n❌ SERVER STARTUP FAILED\n");
    process.exit(1);
  }
})();
