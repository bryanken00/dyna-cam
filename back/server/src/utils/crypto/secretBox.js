import crypto from "node:crypto";
import { logger } from "../../../config/logger.js";

/**
 * Encryption at rest for secrets the API must be able to read back — the courts'
 * camera RTSP URLs, stream keys and Google Drive sign-ins, each company's (and, CR-066, DGSports') Xendit
 * keys, the boxes' live-view keys and open Drive upload addresses. (Passwords and
 * tokens the API only needs to *check* are hashed, not encrypted.)
 *
 * AES-256-GCM. Stored as `v2:<keyId>:<iv>:<tag>:<ciphertext>` (base64url parts;
 * CR-054) — `keyId` names the key it was written with, so the key can be rotated:
 *
 *   DEVICE_SECRET_KEY            the current key: writes, and reads its own values
 *                                (required in production, 32+ random characters)
 *   DEVICE_SECRET_KEY_PREVIOUS   optional, read only: the key being rotated out
 *
 * Values written before CR-054 are `v1:<iv>:<tag>:<ciphertext>` with no key id;
 * they are read with the current key, then the previous one.
 *
 * To rotate: set DEVICE_SECRET_KEY_PREVIOUS to the old key and DEVICE_SECRET_KEY
 * to a new one, restart, run `npm run secrets:reencrypt`, then remove
 * DEVICE_SECRET_KEY_PREVIOUS (docs/cloud-deployment-runbook.md §13). Losing a key
 * that still has values makes them unreadable — keep both in DGSI's password
 * manager until the re-encrypt has run.
 */

const V1 = "v1";
const V2 = "v2";

const isUsableKey = (value) =>
  typeof value === "string" && value.length >= 32 && !value.startsWith("CHANGE_THIS");

const deriveKey = (secret) => crypto.createHash("sha256").update(secret).digest();

/** 8 hex characters naming a key — a hash of it, never the key itself. */
const keyIdOf = (key) =>
  crypto.createHash("sha256").update("dgsports-key-id:").update(key).digest("hex").slice(0, 8);

/**
 * A secret box over explicit keys (the module's own uses the environment). Tests
 * and the re-encrypt script build their own.
 * @param {{ current: string, previous?: string }} secrets - raw key strings
 */
export const createSecretBox = ({ current, previous } = {}) => {
  const currentKey = deriveKey(current);
  const currentId = keyIdOf(currentKey);
  const keys = new Map([[currentId, currentKey]]);
  if (previous && previous !== current) {
    const previousKey = deriveKey(previous);
    keys.set(keyIdOf(previousKey), previousKey);
  }

  const open = (key, iv, tag, ciphertext) => {
    try {
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
      decipher.setAuthTag(Buffer.from(tag, "base64url"));
      return Buffer.concat([
        decipher.update(Buffer.from(ciphertext, "base64url")),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      return null;
    }
  };

  /** Encrypt a string. `null`/`undefined`/"" pass through as `null`. */
  const encrypt = (plaintext) => {
    if (plaintext === null || plaintext === undefined || plaintext === "") return null;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", currentKey, iv);
    const ciphertext = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [V2, currentId, ...[iv, tag, ciphertext].map((part) => part.toString("base64url"))].join(
      ":"
    );
  };

  /**
   * @returns {string|null} the plaintext, or null when empty or unreadable (a key
   *   this API doesn't have, a tampered value)
   */
  const decrypt = (stored) => {
    if (!stored) return null;
    const parts = String(stored).split(":");
    if (parts[0] === V2 && parts.length === 5) {
      const [, keyId, iv, tag, ciphertext] = parts;
      const key = keys.get(keyId);
      return key && iv && tag && ciphertext ? open(key, iv, tag, ciphertext) : null;
    }
    if (parts[0] === V1 && parts.length === 4) {
      const [, iv, tag, ciphertext] = parts;
      if (!iv || !tag || !ciphertext) return null;
      for (const key of keys.values()) {
        const plain = open(key, iv, tag, ciphertext);
        if (plain !== null) return plain;
      }
    }
    return null;
  };

  /** True when a stored value isn't written with the current key (v1, or another key id). */
  const needsReencrypt = (stored) => {
    if (!stored) return false;
    const [prefix, keyId] = String(stored).split(":");
    return !(prefix === V2 && keyId === currentId);
  };

  return { encrypt, decrypt, needsReencrypt, keyId: currentId };
};

const configured = process.env.DEVICE_SECRET_KEY || "";
const configuredPrevious = process.env.DEVICE_SECRET_KEY_PREVIOUS || "";
const usable = isUsableKey(configured);

if (!usable && process.env.NODE_ENV === "production") {
  throw new Error("DEVICE_SECRET_KEY must be set to 32+ random characters in production");
}
if (configuredPrevious && !isUsableKey(configuredPrevious)) {
  throw new Error("DEVICE_SECRET_KEY_PREVIOUS, when set, must be the old 32+ character key");
}

// Outside production a missing key falls back to a key derived from the
// database name, so stored camera URLs survive a restart during development.
// It is not a secret — never rely on it for real cameras.
if (!usable && process.env.NODE_ENV !== "test") {
  logger.warn(
    "DEVICE_SECRET_KEY is not set — camera URLs are encrypted with a development-only key"
  );
}

const box = createSecretBox({
  current: usable ? configured : `dyna-cam-dev-only:${process.env.DB_DATABASE || ""}`,
  previous: configuredPrevious || undefined,
});

/** Encrypt a string with the current key. `null`/`undefined`/"" pass through as `null`. */
export const encryptSecret = box.encrypt;

/**
 * Decrypt a value from `encryptSecret` (either format, current or previous key).
 * @returns {string|null} the plaintext, or null when empty or unreadable
 */
export const decryptSecret = box.decrypt;

/** The environment's secret box — for `utils/crypto/reencrypt.js`. */
export const secretBox = box;

/**
 * A short fingerprint of a stored (encrypted) camera address. Every save
 * re-encrypts with a fresh IV, so it changes whenever the address is saved —
 * the recorder box echoes it so the setup page can tell a report about the new
 * address from one about the old (PLAN-002).
 */
export const cameraVersion = (stored) =>
  stored ? crypto.createHash("sha256").update(String(stored)).digest("hex").slice(0, 12) : null;

/**
 * An RTMP ingest URL safe to show: the stream key (last path segment) hidden
 * except its last 4 characters, e.g.
 * `rtmp://a.rtmp.youtube.com/live2/abcd-efgh-ijkl` → `rtmp://a.rtmp.youtube.com/live2/••••ijkl`.
 */
export const maskRtmpUrl = (url) => {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    parsed.username = "";
    parsed.password = "";
    const parts = parsed.pathname.split("/");
    const key = parts.pop() || "";
    const shown = key.length > 4 ? `••••${key.slice(-4)}` : "••••";
    return `${parsed.protocol}//${parsed.host}${parts.join("/")}/${shown}`;
  } catch {
    return null;
  }
};

/**
 * A camera URL safe to show in the Admin portal: credentials removed, e.g.
 * `rtsp://admin:pw@192.168.1.50:554/stream1` → `rtsp://192.168.1.50:554/stream1`.
 */
export const maskStreamUrl = (url) => {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    parsed.username = "";
    parsed.password = "";
    return parsed.toString();
  } catch {
    return null;
  }
};
