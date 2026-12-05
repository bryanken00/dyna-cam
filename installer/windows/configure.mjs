#!/usr/bin/env node
/**
 * PLAN-011 — run by the Windows installer (installer.nsi) after the files are copied, from
 * <install dir>\tools\configure.mjs with the bundled node.exe:
 *
 *   node tools\configure.mjs --from-env     answers in DGS_* environment variables (the installer)
 *   node tools\configure.mjs [answers.json] answers in a JSON file (deleted once read)
 *   node tools\configure.mjs                an upgrade: keep the settings, re-run setup
 *   node tools\configure.mjs --detect-ip    print this PC's first private IPv4 (the IP page)
 *
 * 1. back\.env.standalone and edge\.env.standalone (CR-053's standalone settings file; the
 *    services run with DOTENV_CONFIG_PATH=.env.standalone): a new install writes them from each
 *    part's .env.example.standalone with the installer's answers; an existing file (upgrade) is
 *    kept — only settings it doesn't have yet are added. An install from before .env.standalone
 *    has its .env renamed to .env.standalone, settings and all. Placeholder or empty secrets are
 *    generated.
 * 2. The API's JWT keys (back\scripts\generate-keys.js) when missing.
 * 3. back\scripts\setup-database.js — migrations, the company, its Owner, its venue and the
 *    box enroll key file (CR-053). A failure stops the install with its message.
 * 4. OWNER_PASSWORD is removed from back\.env.standalone afterwards (only used to make the Owner).
 *
 * Never prints a password, secret or key. Exit codes: 0 ok, 1 bad input, 2 setup failed.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const API_PORT = 4021;
/** The settings file of each part (CR-053): back/ and edge/ read it via DOTENV_CONFIG_PATH. */
export const ENV_NAME = ".env.standalone";
/** Its committed template; the plain .env.example when an older package lacks it. */
const TEMPLATES = [".env.example.standalone", ".env.example"];
const SECRET_KEYS = ["CSRF_SECRET", "LOG_SALT", "UPLOAD_URL_SECRET", "DEVICE_SECRET_KEY"];

/** "KEY=value" lines → Map (comments and blank lines ignored; the last one wins). */
export function parseEnv(text) {
  const map = new Map();
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m) map.set(m[1], m[2]);
  }
  return map;
}

/** A value .env can hold on one line: no line breaks. */
const clean = (value) => String(value ?? "").replace(/[\r\n]+/g, " ").trim();

/**
 * Set `values` in an .env text: replaces each KEY= line (the first; later duplicates are
 * dropped) or appends it under `heading`. Comments and order are kept.
 */
export function setEnv(text, values, heading = "# Added by the DiGiSports Cam installer") {
  let lines = String(text || "").split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const appended = [];
  for (const [key, raw] of Object.entries(values)) {
    const value = clean(raw);
    const re = new RegExp(`^${key}=`);
    const first = lines.findIndex((l) => re.test(l));
    if (first === -1) {
      appended.push(`${key}=${value}`);
      continue;
    }
    lines[first] = `${key}=${value}`;
    lines = lines.filter((l, i) => i === first || !re.test(l));
  }
  if (appended.length) lines.push("", heading, ...appended);
  return `${lines.join("\n")}\n`;
}

/** A placeholder or missing secret needs a new one. */
export const needsSecret = (value) => !value || value.startsWith("CHANGE_THIS") || value.length < 32;

const randomHex = () => crypto.randomBytes(32).toString("hex");

/** The LAN address the QR signs and phones use: "192.168.1.50". */
export function checkIp(ip) {
  const value = clean(ip);
  const parts = value.split(".");
  const ok =
    parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255) && value !== "0.0.0.0";
  if (!ok) throw new InputError(`"${value}" isn't an IPv4 address like 192.168.1.50`);
  return value;
}

export class InputError extends Error {}

/** Every standalone install sends as DiGiSports Cam — fixed, not asked (the address is verified in our SendGrid). */
export const MAIL_FROM = "DiGiSports Cam <no-reply@dynamicglobalsoft.ph>";

/**
 * CR-063: the product was DGSports. An update renames these settings where an install still
 * has that old default; a name the venue chose itself is kept.
 */
export const OLD_NAME = "DGSports";
export const RENAMED = { APP_NAME: "DiGiSports Cam", ALERT_DISCORD_USERNAME: "DiGiSports Cam" };

/** An .env text with RENAMED applied where the value is still OLD_NAME (quoted or not). */
export function renameProduct(text) {
  const have = parseEnv(text);
  const values = {};
  for (const [key, name] of Object.entries(RENAMED)) {
    const value = (have.get(key) || "").trim().replace(/^(["'])(.*)\1$/, "$2");
    if (value === OLD_NAME) values[key] = name;
  }
  return Object.keys(values).length ? setEnv(text, values) : text;
}

/**
 * Email through SendGrid (optional): the player's Google Drive link, password resets and venue
 * alerts. Without a key nothing is sent — emails are only written to the log. The sender is
 * always MAIL_FROM. → { SENDGRID_API_KEY, MAIL_FROM }
 */
export function mailValues(answers) {
  const key = clean(answers.sendgridKey);
  if (key && !key.startsWith("SG.")) throw new InputError('A SendGrid API key starts with "SG."');
  return { SENDGRID_API_KEY: key, MAIL_FROM };
}

/** back\.env.standalone values for a NEW install, from the installer's answers. */
export function backValues(answers) {
  const ip = checkIp(answers.lanIp);
  const site = `http://${ip}:${API_PORT}`;
  const db = answers.db || {};
  for (const [field, label] of [
    ["host", "database host"],
    ["user", "database user"],
    ["name", "database name"],
  ]) {
    if (!clean(db[field])) throw new InputError(`Missing the ${label}`);
  }
  if (!/^[A-Za-z0-9_]{1,64}$/.test(clean(db.name))) {
    throw new InputError("The database name may use letters, digits and _ only");
  }
  const mail = mailValues(answers);
  if (!clean(answers.ownerEmail) || !clean(answers.ownerPassword)) {
    throw new InputError("Missing the Owner's email or password");
  }
  return {
    NODE_ENV: "production",
    PORT: String(API_PORT),
    APP_URL: site,
    PLAYER_APP_URL: "",
    WEB_DIST: "./web",
    FRONTEND_URL: site,
    ALLOWED_ORIGINS: [site, `http://localhost:${API_PORT}`, `http://127.0.0.1:${API_PORT}`].join(","),
    // Plain HTTP on the venue LAN (back\server\src\middlewares\csrf.middleware.js)
    ALLOW_CROSS_SITE_CSRF: "false",
    COOKIE_SECURE: "false",
    DB_HOST: clean(db.host),
    DB_PORT: String(Number(db.port) || 3306),
    DB_USER: clean(db.user),
    DB_PASS: db.password ?? "",
    DB_DATABASE: clean(db.name),
    COMPANY_NAME: clean(answers.companyName),
    VENUE_NAME: clean(answers.venueName),
    OWNER_EMAIL: clean(answers.ownerEmail).toLowerCase(),
    OWNER_PASSWORD: answers.ownerPassword,
    ...mail,
    GOOGLE_CLIENT_ID: clean(answers.googleClientId),
    GOOGLE_CLIENT_SECRET: clean(answers.googleClientSecret),
    // Google accepts localhost here, never a LAN IP: connect Drive from a browser on this PC
    GOOGLE_REDIRECT_URI: `http://localhost:${API_PORT}/api/v1/oauth/google/callback`,
    GOOGLE_LOGIN_REDIRECT_URI: "",
    RATE_LIMIT_STORE: "memory",
    // The .env.example.standalone template turns alerts off for development; a venue wants them
    ALERTS_ENABLED: "true",
    ENABLE_EMAIL_WORKER: "false",
    PAYMENT_SANDBOX: "false",
  };
}

/** Settings an upgraded install gets only when its .env doesn't have them yet. */
const BACK_UPGRADE_DEFAULTS = { WEB_DIST: "./web", COOKIE_SECURE: "false" };

/** edge\.env.standalone settings a reinstall fills in when they are missing or empty. */
const EDGE_REQUIRED = ["API_URL", "DATA_DIR", "FFMPEG_PATH", "FFPROBE_PATH"];

/** edge\.env.standalone values for a NEW install. */
export function edgeValues(root) {
  return {
    API_URL: `http://127.0.0.1:${API_PORT}`,
    ENROLL_KEY: "",
    VENUE_ID: "",
    DATA_DIR: "./data",
    ENCODER: "auto",
    FFMPEG_PATH: path.join(root, "ffmpeg", "ffmpeg.exe"),
    FFPROBE_PATH: path.join(root, "ffmpeg", "ffprobe.exe"),
    LIVE_HOST: "",
    CERT_PATH: "",
  };
}

/**
 * The text for an .env file. New: the example + `values`. Existing: kept as it is, plus the
 * example's settings it lacks (with `upgradeDefaults` winning over the example's value).
 * Both: secrets that are placeholders or empty are generated.
 */
export function buildEnv({
  exampleText,
  existingText,
  values,
  upgradeDefaults = {},
  secrets = [],
  fillEmpty = [],
}) {
  let text;
  if (existingText == null) {
    text = setEnv(exampleText, values);
  } else {
    const have = parseEnv(existingText);
    const missing = {};
    // A setting this install must have: missing, or present but empty → the install's value
    const required = (key) => fillEmpty.includes(key) && values[key];
    for (const [key, value] of parseEnv(exampleText)) {
      if (!have.has(key)) {
        missing[key] = required(key) ? values[key] : key in upgradeDefaults ? upgradeDefaults[key] : value;
      }
    }
    for (const [key, value] of Object.entries(upgradeDefaults)) {
      if (!have.has(key)) missing[key] = value;
    }
    const empty = {};
    for (const key of fillEmpty) {
      if (have.has(key) && !String(have.get(key)).trim() && values[key]) empty[key] = values[key];
    }
    if (Object.keys(empty).length) existingText = setEnv(existingText, empty);
    text = Object.keys(missing).length ? setEnv(existingText, missing, "# Added by a DiGiSports Cam update") : existingText;
  }
  const now = parseEnv(text);
  const fresh = {};
  for (const key of secrets) if (needsSecret(now.get(key) || "")) fresh[key] = randomHex();
  return Object.keys(fresh).length ? setEnv(text, fresh) : text;
}

const readIf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);

/** Writes a settings file only the current account (and administrators) should read. */
function writePrivate(file, text) {
  fs.writeFileSync(file, text, { mode: 0o600 });
}

/** The installer's answers from DGS_* environment variables; null when there are none (upgrade). */
export function answersFromEnv(env) {
  if (!env.DGS_OWNER_EMAIL && !env.DGS_LAN_IP) return null;
  return {
    lanIp: env.DGS_LAN_IP,
    db: {
      host: env.DGS_DB_HOST,
      port: env.DGS_DB_PORT,
      user: env.DGS_DB_USER,
      password: env.DGS_DB_PASS ?? "",
      name: env.DGS_DB_NAME,
    },
    companyName: env.DGS_COMPANY,
    venueName: env.DGS_VENUE,
    ownerEmail: env.DGS_OWNER_EMAIL,
    ownerPassword: env.DGS_OWNER_PASSWORD,
    googleClientId: env.DGS_GOOGLE_ID,
    googleClientSecret: env.DGS_GOOGLE_SECRET,
    sendgridKey: env.DGS_SENDGRID_KEY,
  };
}

/** This PC's first private IPv4 (192.168/16, 10/8, 172.16/12), or "". */
export function detectLanIp(interfaces = os.networkInterfaces()) {
  const isPrivate = (a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
  for (const entries of Object.values(interfaces || {})) {
    for (const e of entries || []) {
      if ((e.family === "IPv4" || e.family === 4) && !e.internal && isPrivate(e.address)) return e.address;
    }
  }
  return "";
}

/** Run a back\scripts\ script with this node.exe; its own output goes to the installer log. */
function runBackScript(backDir, script, args = []) {
  // The answers (passwords) aren't passed on: the script reads back\.env.standalone
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("DGS_")));
  const run = spawnSync(process.execPath, [path.join("scripts", script), ...args], {
    cwd: backDir,
    encoding: "utf8",
    env: { ...env, NODE_ENV: "production", DOTENV_CONFIG_PATH: ENV_NAME },
  });
  return { ok: run.status === 0, output: `${run.stdout || ""}${run.stderr || ""}` };
}

/**
 * Plain ASCII for the installer's log: NSIS reads a child's output in the ANSI code page, so
 * UTF-8 "…" showed as "â€¦". Common punctuation is spelled out; anything else non-ASCII goes.
 */
export const toAscii = (text) =>
  String(text)
    .replace(/…/g, "...")
    .replace(/[—–]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/→/g, "->")
    .replace(/[^\x09\x0a\x0d\x20-\x7e]/g, "")
    .replace(/^ +/gm, "");

/**
 * Setup output safe to show, in plain ASCII: every value from .env in `secretsToHide` is masked
 * as *** where it appears. Masked, not the line dropped: a DB_PASS of "password" used to drop
 * "This password is too common" — the one line that said what was wrong.
 */
export function safeOutput(output, secretsToHide = []) {
  const secrets = secretsToHide.filter(Boolean).sort((a, b) => b.length - a.length);
  return String(output || "")
    .split(/\r?\n/)
    .map((line) => secrets.reduce((text, secret) => text.split(secret).join("***"), line))
    .map(toAscii)
    .filter((line) => line.trim())
    .join("\n");
}

/** A part's settings template text (.env.example.standalone, else .env.example). */
function templateText(dir) {
  const file = TEMPLATES.map((name) => path.join(dir, name)).find((f) => fs.existsSync(f));
  if (!file) throw new Error(`${dir} has no .env.example.standalone`);
  return fs.readFileSync(file, "utf8");
}

/**
 * An install from before .env.standalone keeps its settings: <dir>\.env becomes
 * <dir>\.env.standalone (only when there isn't one yet). → true when it moved one.
 */
export function migrateEnv(dir) {
  const oldFile = path.join(dir, ".env");
  const newFile = path.join(dir, ENV_NAME);
  if (fs.existsSync(newFile) || !fs.existsSync(oldFile)) return false;
  fs.renameSync(oldFile, newFile);
  return true;
}

export function configure({ root, answers, log = console.log }) {
  const backDir = path.join(root, "back");
  const edgeDir = path.join(root, "edge");
  const backEnvFile = path.join(backDir, ENV_NAME);
  const edgeEnvFile = path.join(edgeDir, ENV_NAME);
  for (const [dir, label] of [
    [backDir, "back"],
    [edgeDir, "edge"],
  ]) {
    if (migrateEnv(dir)) log(`Moved ${label}\\.env to ${label}\\${ENV_NAME} (settings kept)`);
  }
  const upgrade = fs.existsSync(backEnvFile);

  if (!upgrade && !answers) throw new InputError("A new install needs the installer's answers");
  const backText = buildEnv({
    exampleText: templateText(backDir),
    existingText: readIf(backEnvFile),
    values: upgrade ? {} : backValues(answers),
    upgradeDefaults: BACK_UPGRADE_DEFAULTS,
    secrets: SECRET_KEYS,
  });
  // The sender is fixed: an update puts it back if it was changed
  const fixedText =
    parseEnv(backText).get("MAIL_FROM") === MAIL_FROM ? backText : setEnv(backText, { MAIL_FROM });
  writePrivate(backEnvFile, renameProduct(fixedText));
  log(upgrade ? `Kept back\\${ENV_NAME} (added any new settings)` : `Wrote back\\${ENV_NAME}`);

  const edgeExisted = fs.existsSync(edgeEnvFile);
  const edgeText = buildEnv({
    exampleText: templateText(edgeDir),
    existingText: readIf(edgeEnvFile),
    values: edgeValues(root),
    upgradeDefaults: {},
    // An earlier, interrupted install can leave these empty; the box won't start without them
    fillEmpty: EDGE_REQUIRED,
  });
  writePrivate(edgeEnvFile, edgeText);
  log(edgeExisted ? `Kept edge\\${ENV_NAME} (added any new settings)` : `Wrote edge\\${ENV_NAME}`);

  if (!fs.existsSync(path.join(backDir, "auth-keys", "private.pem"))) {
    const keys = runBackScript(backDir, "generate-keys.js");
    if (!keys.ok) throw new Error(`Making the sign-in keys failed:\n${safeOutput(keys.output)}`);
    log("Made the sign-in keys");
  }

  log("Setting up the database (this can take a minute)...");
  const env = parseEnv(fs.readFileSync(backEnvFile, "utf8"));
  const hide = [
    env.get("DB_PASS"),
    env.get("OWNER_PASSWORD"),
    env.get("SENDGRID_API_KEY"),
    env.get("GOOGLE_CLIENT_SECRET"),
    ...SECRET_KEYS.map((k) => env.get(k)),
  ];
  const setup = runBackScript(backDir, "setup-database.js");
  log(safeOutput(setup.output, hide));
  if (!setup.ok) {
    const err = new Error(
      "The database setup failed - the reason is in the lines just above. Usually it is the " +
        "MySQL login (is MySQL running; are the user, password and host right?) or an Owner " +
        "password that is too short or too common. Fix it, then run the installer again."
    );
    err.code = "SETUP_FAILED";
    throw err;
  }

  // The Owner exists now; the password isn't needed in a file any more
  if (env.get("OWNER_PASSWORD")) {
    writePrivate(backEnvFile, setEnv(fs.readFileSync(backEnvFile, "utf8"), { OWNER_PASSWORD: "" }));
    log(`Removed OWNER_PASSWORD from back\\${ENV_NAME} (the Owner is made)`);
  }
  return { upgrade };
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const arg = process.argv[2];
  if (arg === "--detect-ip") {
    console.log(detectLanIp());
    return;
  }
  let answers = null;
  if (arg === "--from-env") {
    answers = answersFromEnv(process.env);
  } else if (arg) {
    const answersFile = arg;
    try {
      answers = JSON.parse(fs.readFileSync(answersFile, "utf8").replace(/^\uFEFF/, ""));
    } finally {
      fs.rmSync(answersFile, { force: true });
    }
  }
  try {
    const { upgrade } = configure({ root, answers });
    console.log(upgrade ? "Update configured." : "Install configured.");
  } catch (err) {
    console.error(err.message);
    process.exit(err instanceof InputError ? 1 : 2);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
