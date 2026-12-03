import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Secrets with no recognisable shape — ENROLL_KEY from .env, and (BUG-040) each
 * camera's password from /config — masked wherever they appear.
 */
const secrets = new Set();
export function registerSecret(value, minLength = 8) {
  const secret = String(value ?? "");
  if (secret.length >= minLength) secrets.add(secret);
}

/**
 * BUG-040: register the password of a camera address (`rtsp://user:pass@host/…`),
 * raw and decoded, so it is masked even where the URL pattern can't find it —
 * a password with a space breaks the URL apart in a log line.
 */
export function registerUrlPassword(url) {
  const value = String(url ?? "");
  const start = value.indexOf("://");
  const at = value.lastIndexOf("@");
  if (start === -1 || at <= start) return;
  const info = value.slice(start + 3, at);
  const colon = info.indexOf(":");
  if (colon === -1) return;
  const password = info.slice(colon + 1);
  registerSecret(password, 4);
  try {
    registerSecret(decodeURIComponent(password), 4);
  } catch {
    // not percent-encoded
  }
}

const maskUserinfo = (_m, scheme, info) => {
  const colon = info.indexOf(":");
  return colon === -1 ? `${scheme}***@` : `${scheme}${info.slice(0, colon)}:***@`;
};

/**
 * Hide the password in every URL inside `text`:
 * `rtsp://admin:secret@10.0.0.5/stream1` → `rtsp://admin:***@10.0.0.5/stream1`,
 * and the stream key of every RTMP URL: `rtmp://host/live2/abcdwxyz` → `rtmp://host/live2/****wxyz`.
 * A camera (rtsp) address's userinfo runs up to its LAST "@", so a raw "@" or
 * "/" in the password is covered (BUG-040); other URLs' stops at the first "/".
 */
export function maskCredentials(text) {
  if (text === null || text === undefined) return text;
  let out = String(text);
  for (const secret of secrets) out = out.split(secret).join("****");
  return (
    out
      .replace(/(rtsps?:\/\/)([^\s'"<>]*)@/gi, maskUserinfo)
      .replace(/([a-z][a-z0-9+.-]{0,20}:\/\/)([^\s/]*)@/gi, maskUserinfo)
      // Device tokens: "dcb_…" from enrolment, and anything after "Device " in a header
      .replace(/\bdcb_[A-Za-z0-9_-]{4,}/g, "dcb_****")
      .replace(/\b(Device )[A-Za-z0-9_-]{12,}/g, "$1****")
      // CR-040: a Google Drive upload session's address is its own credential
      .replace(/([?&]upload_id=)[^&\s"'<>]+/g, "$1****")
      // RTMP ingest URLs carry the stream key in the path: keep the app, show ≤ 4 chars of the key
      .replace(/(rtmps?:\/\/[^\s/'"|\])]+)(\/[^\s'"|\]),]*)/gi, (_m, base, pathPart) => {
        const parts = pathPart.slice(1).split("/");
        const keep = parts.length >= 2 ? `/${parts[0]}/` : "/";
        const secret = parts.length >= 2 ? parts.slice(1).join("/") : parts[0];
        return secret
          ? `${base}${keep}****${secret.split("?")[0].slice(-4)}`
          : `${base}${pathPart}`;
      })
  );
}

/**
 * This machine, as a URL's hostname (`new URL(…).hostname`): the only place plain
 * http:// is allowed — for the API (CR-044) and for Drive uploads (tests).
 */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
export const isLoopbackHost = (hostname) => LOOPBACK_HOSTS.has(String(hostname).toLowerCase());

/** A business ID that is safe as a folder name; anything else is hashed. */
export function safeId(id) {
  const value = String(id ?? "");
  if (/^[A-Za-z0-9_-]{1,64}$/.test(value)) return value;
  return `id-${crypto.createHash("sha1").update(value).digest("hex").slice(0, 16)}`;
}

/**
 * A court camera's buffer folder name: `<safeId(courtId)>` for camera 1,
 * `<safeId(courtId)>~cam2` for camera 2 (`~` is never in a safeId, so it
 * can't collide with another court).
 */
export const CAM2_SUFFIX = "~cam2";
export const cameraDirName = (courtId, camera = 1) =>
  `${safeId(courtId)}${camera === 2 ? CAM2_SUFFIX : ""}`;
/** The court folder name a buffer folder belongs to (camera 2's without its suffix). */
export const courtDirName = (dirName) =>
  dirName.endsWith(CAM2_SUFFIX) ? dirName.slice(0, -CAM2_SUFFIX.length) : dirName;

/** Truncate to `max` characters (the API caps reasons/messages at 255). */
export const truncate = (text, max = 255) => {
  const value = String(text ?? "").trim();
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
};

/** Sleep that ends early (without throwing) when `signal` aborts. */
export function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}

/**
 * Exponential delay without jitter: base·2^(attempt-1), capped. attempt starts
 * at 1. For local retries only (a camera on the LAN, a restream, a failed step
 * on this box) — anything that calls the API uses backoffMs.
 */
export const expBackoffMs = (attempt, baseMs, maxMs) =>
  Math.min(maxMs, baseMs * 2 ** Math.max(0, Math.min(attempt - 1, 20)));

/**
 * CR-053: exponential backoff with full jitter — a random wait in
 * [0, base·2^(attempt-1)] (capped), so a fleet of boxes that lost the API at
 * the same moment doesn't come back in step. attempt starts at 1.
 */
export const backoffMs = (attempt, baseMs, maxMs, random = Math.random) =>
  Math.round(random() * expBackoffMs(attempt, baseMs, maxMs));

/**
 * CR-053: the last error writing to DATA_DIR's disk (no space, read-only, I/O),
 * for the heartbeat: { message, atMs } or null. Kept in memory for this run.
 */
const DISK_ERROR_CODES = new Set(["ENOSPC", "EDQUOT", "EROFS", "EIO"]);
let lastDiskError = null;
export const isDiskError = (err) => DISK_ERROR_CODES.has(err?.code);
export function noteDiskError(message, atMs = Date.now()) {
  lastDiskError = { message: truncate(maskCredentials(message), 255), atMs };
}
export const lastDiskWriteError = () => lastDiskError;
/** Tests only. */
export const clearDiskError = () => {
  lastDiskError = null;
};

/**
 * Write JSON atomically, so a power cut leaves either the old file or the new
 * one, never half of one (BUG-038): write a temp file, fsync it, rename it over
 * the file, then fsync the folder so the rename itself is on disk. Without the
 * fsyncs a journalling file system may commit the rename before the data and
 * leave an empty file after a power cut.
 */
export async function writeJsonAtomic(file, value, mode = 0o600) {
  try {
    await writeJsonFile(file, value, mode);
  } catch (err) {
    if (isDiskError(err)) noteDiskError(`${err.code} writing ${path.basename(file)}`);
    throw err;
  }
}

async function writeJsonFile(file, value, mode) {
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const handle = await fs.open(tmp, "w", mode);
  try {
    await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(tmp, file);
  await syncDir(dir);
}

/** fsync a folder (its entries); a no-op where folders can't be opened (Windows). */
async function syncDir(dir) {
  let handle;
  try {
    handle = await fs.open(dir, "r");
    await handle.sync();
  } catch {
    // Windows: EISDIR / EPERM — NTFS commits the rename with its own journal
  } finally {
    await handle?.close().catch(() => {});
  }
}

/**
 * Read JSON; `fallback` when the file is missing. A corrupt file is moved aside
 * (`<file>.corrupt-<ms>`) and `onCorrupt(movedTo)` is called, so the caller can
 * log it and rebuild what the file held instead of trusting the empty fallback.
 */
export async function readJson(file, fallback, { onCorrupt } = {}) {
  let text;
  try {
    text = await fs.readFile(file, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch (_err) {
    const movedTo = `${file}.corrupt-${Date.now()}`;
    await fs.rename(file, movedTo).catch(() => {});
    onCorrupt?.(movedTo);
    return fallback;
  }
}
