import crypto from "node:crypto";

/**
 * CR-056: time-based one-time codes for super admins (RFC 6238 over RFC 4226) —
 * HMAC-SHA1, 6 digits, a 30-second step, the step before and after accepted
 * (a phone clock a little off). Built on node:crypto: no dependency.
 *
 * The secret is 20 random bytes shown as base32 (what authenticator apps take),
 * stored encrypted with utils/crypto/secretBox.js. Recovery codes are 10
 * random codes `xxxxx-xxxxx` (base32 letters/digits), stored as SHA-256 hashes.
 */

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
export const RECOVERY_CODE_COUNT = 10;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** @param {Buffer} bytes @returns {string} base32 without padding */
export const base32Encode = (bytes) => {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
};

/** @param {string} text base32 (spaces, case and padding ignored) @returns {Buffer} */
export const base32Decode = (text) => {
  const clean = String(text)
    .toUpperCase()
    .replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) throw new Error("Not a base32 secret");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
};

/** A new authenticator secret (base32, 160 bits). */
export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));

/** The 30-second step a moment falls in. */
export const totpStep = (nowMs = Date.now()) => Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);

/** The 6-digit code for a step (RFC 4226 dynamic truncation). */
export const totpCode = (secret, step = totpStep()) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = crypto.createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary = hmac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
};

const sameText = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

/**
 * Check a 6-digit code against the secret: this step, the one before or the one
 * after. A step at or before `lastStep` (a code already used) never counts.
 * @returns {number|null} the step it matched, or null
 */
export const verifyTotp = (secret, code, { nowMs = Date.now(), lastStep = null } = {}) => {
  const typed = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(typed)) return null;
  const current = totpStep(nowMs);
  let matched = null;
  for (const step of [current - 1, current, current + 1]) {
    // Every candidate is computed, so the time taken never says which one matched
    if (sameText(totpCode(secret, step), typed) && matched === null) matched = step;
  }
  if (matched === null) return null;
  if (lastStep !== null && lastStep !== undefined && matched <= Number(lastStep)) return null;
  return matched;
};

/** The link an authenticator app reads from the QR code. */
export const otpauthUri = ({ secret, account, issuer = "DGSports" }) =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}` +
  `&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_STEP_SECONDS}`;

/** Is this a 6-digit authenticator code (rather than a recovery code)? */
export const looksLikeTotp = (code) => /^\d{6}$/.test(String(code || "").replace(/\s/g, ""));

/** A recovery code as stored: upper case, no spaces or dashes. */
export const normalizeRecoveryCode = (code) =>
  String(code || "")
    .toUpperCase()
    .replace(/[\s-]/g, "");

export const hashRecoveryCode = (code) =>
  crypto.createHash("sha256").update(normalizeRecoveryCode(code)).digest("hex");

/** RECOVERY_CODE_COUNT new codes, shown once: `ABCDE-FGHIJ` (50 bits each). */
export const newRecoveryCodes = () =>
  Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const text = base32Encode(crypto.randomBytes(7)).slice(0, 10);
    return `${text.slice(0, 5)}-${text.slice(5)}`;
  });
