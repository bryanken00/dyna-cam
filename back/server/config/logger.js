import path from "path";
import { fileURLToPath } from "url";
import winston from "winston";
import "winston-daily-rotate-file";
import { logContext } from "../src/utils/requestContext.js";
const { format } = winston;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOG_DIR = path.join(__dirname, "../../logs");

// How long rotated log files are kept. Sign-in and other security events are
// also written to the audit_trail table, which is not rotated; these files are
// the supporting detail (errors, request failures), kept for 90 days by default.
const retentionDays = parseInt(process.env.LOG_RETENTION_DAYS, 10);
const LOG_RETENTION = `${Number.isInteger(retentionDays) && retentionDays > 0 ? retentionDays : 90}d`;

const isDevelopment = process.env.NODE_ENV === "development";

/**
 * CR-055: every line carries the request (or job) it was logged in — requestId,
 * companyId, accountId / playerId, venueId — from utils/requestContext.js. A
 * field the call itself passes wins.
 */
const withContext = format((info) => {
  for (const [key, value] of Object.entries(logContext())) {
    if (info[key] === undefined) info[key] = value;
  }
  return info;
});

/**
 * CR-055: one JSON object per line in the files (and on the console outside
 * development), so the logs can be searched by any field:
 *   {"level":"error","message":"…","requestId":"…","companyId":"…","timestamp":"2026-12-03T04:05:06.789Z"}
 * e.g. `grep '"requestId":"<id>"' logs/combined-*.log`, or `jq 'select(.companyId == "<id>")'`.
 */
const jsonLines = format.combine(format.errors({ stack: true }), format.timestamp(), format.json());

/** Development console: the coloured one-liner, context included. */
const devConsole = format.combine(
  format.colorize(),
  format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
  format.printf(({ timestamp, level, message, ...meta }) => {
    return `${timestamp} [${level}]: ${message} ${
      Object.keys(meta).length > 0 ? JSON.stringify(meta) : ""
    }`;
  })
);

// Define different transports for different log levels and destinations
const consoleTransport = new winston.transports.Console({
  level: isDevelopment ? "debug" : "info", // Log messages with severity 'info' and above to console
  format: isDevelopment ? devConsole : jsonLines,
});

const rotatingFile = (name, level) =>
  new winston.transports.DailyRotateFile({
    level,
    filename: path.join(LOG_DIR, `${name}-%DATE%.log`),
    datePattern: "YYYY-MM-DD",
    zippedArchive: true,
    maxSize: "20m",
    maxFiles: LOG_RETENTION,
    format: jsonLines,
  });

// Only 'error' to error-*.log; 'info' and above (incl. the access log) to combined-*.log
const fileErrorTransport = rotatingFile("error", "error");
const fileAllTransport = rotatingFile("combined", "info");

// Create the logger instance
// For general application logging
export const logger = winston.createLogger({
  format: withContext(), // before every transport's own format
  transports: [
    consoleTransport, // Logs all 'info' and above to console
    fileErrorTransport, // Only logs 'error' to error-*.log
    fileAllTransport, // Logs 'info' and above to combined-*.log
  ],
  exceptionHandlers: [
    new winston.transports.File({
      filename: path.join(LOG_DIR, "exceptions.log"),
      format: jsonLines,
    }),
  ],
  rejectionHandlers: [
    new winston.transports.File({
      filename: path.join(LOG_DIR, "rejections.log"),
      format: jsonLines,
    }),
  ],
});

// HTTP logger: unexpected request errors with their (masked) body, query and params
export const httpLogger = winston.createLogger({
  format: withContext(),
  transports: [rotatingFile("http", "error")],
});

export const maskSensitiveData = (data, sensitiveKeys) => {
  if (data === null || typeof data !== "object") {
    return data;
  }

  const maskedData = Array.isArray(data) ? [] : {};

  for (const key in data) {
    if (Object.hasOwnProperty.call(data, key)) {
      const lowerKey = key.toLowerCase();
      const isSensitive = sensitiveKeys.some((sensitiveKey) =>
        lowerKey.includes(sensitiveKey.toLowerCase())
      );

      if (isSensitive && data[key] !== undefined) {
        maskedData[key] = "***"; // Replace with **
      } else {
        maskedData[key] = maskSensitiveData(data[key], sensitiveKeys); // Recursive call
      }
    }
  }

  return maskedData;
};
