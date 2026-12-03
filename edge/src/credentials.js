import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { backoffMs, sleep as defaultSleep, readJson, writeJsonAtomic } from "./util.js";

/**
 * How the box proves who it is (PLAN-002 Phase I — boxes are set up from
 * .env only):
 *
 *   1. DATA_DIR/device.json — the token from an earlier enrolment (mode 0600)
 *   2. ENROLL_KEY + VENUE_ID (+ BOX_NAME) in .env — enrol ONCE with
 *      POST /pair/enroll; the token is saved to device.json and the key is
 *      never sent again
 *
 * A key + venue the API refused (400) is remembered as a hash in
 * enroll-refused.json, so a restart doesn't send the same wrong values again
 * (they count towards the API's pause for everyone); changing either in .env
 * tries again.
 *
 * A revoked box writes DATA_DIR/revoked.json and never enrols again by itself:
 * a person deletes that file. The token and the key are never logged.
 *
 * BUG-037: "revoked" means the API itself (its JSON envelope with code
 * TOKEN_INVALID — never a bare 401 from a proxy or firewall) has refused the
 * token for at least REVOCATION_GRACE_MS, with no accepted request in between
 * (`RevocationWatch`). Until then the box keeps recording on its cached config.
 */

export const DEVICE_FILE = "device.json";
export const REVOKED_FILE = "revoked.json";
export const REFUSED_FILE = "enroll-refused.json";
/** BUG-037: when the API first refused the token (survives a restart). */
export const SUSPECT_FILE = "token-refused.json";
/** How long the API must keep refusing the token before the box counts as revoked. */
export const REVOCATION_GRACE_MS = 10 * 60_000;
/** The API's code for an unknown or revoked device token (deviceAuth.middleware.js). */
export const TOKEN_INVALID = "TOKEN_INVALID";
/** Enrolment turned off on the API (403), or no answer: try again this often at most. */
export const ENROLL_RETRY_MAX_MS = 5 * 60_000;

/** A person must act (fix .env, delete revoked.json); the message says what to do. */
export class CredentialsError extends Error {}

export const revokedMessage = (dataDir) =>
  `This box was revoked — delete ${path.join(dataDir, REVOKED_FILE)} (and check .env) to enrol it again`;

/** Hash of the values that were refused (never the key itself on disk). */
export const enrollHash = (enrollKey, venueId) =>
  crypto.createHash("sha256").update(`${venueId}\n${enrollKey}`).digest("hex");

export async function loadStoredDevice(dataDir) {
  const data = await readJson(path.join(dataDir, DEVICE_FILE), null);
  return typeof data?.token === "string" && data.token ? data : null;
}

/** Saved atomically with mode 0600: the token is the box's password. */
export const saveDevice = (dataDir, data) =>
  writeJsonAtomic(path.join(dataDir, DEVICE_FILE), data, 0o600);

export const forgetDevice = (dataDir) => fsp.rm(path.join(dataDir, DEVICE_FILE), { force: true });

export const loadRevoked = (dataDir) => readJson(path.join(dataDir, REVOKED_FILE), null);

export async function isRefused(dataDir, enrollKey, venueId) {
  const refused = await readJson(path.join(dataDir, REFUSED_FILE), []);
  return Array.isArray(refused) && refused.includes(enrollHash(enrollKey, venueId));
}

export async function markRefused(dataDir, enrollKey, venueId) {
  const file = path.join(dataDir, REFUSED_FILE);
  const refused = await readJson(file, []);
  const list = Array.isArray(refused) ? refused : [];
  const hash = enrollHash(enrollKey, venueId);
  if (!list.includes(hash)) list.push(hash);
  await writeJsonAtomic(file, list.slice(-20), 0o600);
}

const REFUSED_HINT =
  "Check that ENROLL_KEY is exactly the company's enroll key (back office → Companies → the company → Enroll key) and VENUE_ID is that company's venue's ID " +
  "(Admin → Setup → Venues → the venue → Copy ID), then restart.";

/**
 * POST /pair/enroll until it answers. 400/422 (wrong key or venue) is final;
 * 403 (enrolment off on the API) and 404 (an API without enrolment) retry
 * every 5 min; 429 waits Retry-After (else 60 s); network/5xx back off
 * 2 s → 5 min. → { token, device, venue }
 */
export async function enroll({ settings, api, agentVersion, log, sleep = defaultSleep }) {
  const { enrollKey, venueId, boxName } = settings;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const data = await api.enroll({ enrollKey, venueId, name: boxName, agentVersion });
      if (typeof data?.token !== "string" || !data.token) throw new Error("no token in the answer");
      return data;
    } catch (err) {
      if (err.status === 400 || err.status === 422) {
        await markRefused(settings.dataDir, enrollKey, venueId);
        throw new CredentialsError(
          `The API refused this box's ENROLL_KEY / VENUE_ID ("${err.detail || "not accepted"}"). ${REFUSED_HINT}`
        );
      }
      let delay;
      if (err.status === 403) {
        delay = ENROLL_RETRY_MAX_MS;
        log.error(
          "The API refused enrolment (403) — check that the company has an enroll key in the back office and is active; trying again in 5 min"
        );
      } else if (err.status === 404) {
        delay = ENROLL_RETRY_MAX_MS;
        log.error("The API has no enrolment (404) — update the API; trying again in 5 min");
      } else if (err.status === 429) {
        delay = err.retryAfterMs ?? 60_000;
        log.warn(`enrolling is paused by the API, trying again in ${Math.round(delay / 1000)}s`);
      } else if (err.status === 503 && err.retryAfterMs) {
        // CR-053: the API says when to come back
        delay = Math.min(err.retryAfterMs, ENROLL_RETRY_MAX_MS);
        log.warn(`the API is busy, enrolling again in ${Math.round(delay / 1000)}s`);
      } else {
        // CR-053: jittered, so boxes don't all come back at once after an outage
        delay = backoffMs(attempt, 2000, ENROLL_RETRY_MAX_MS);
        log.warn(`enrolling failed, trying again in ${Math.round(delay / 1000)}s`, err);
      }
      await sleep(delay);
    }
  }
}

/** Enrol with .env, save the token. → { token, source: "enrolled", device } */
async function enrollAndSave({ settings, api, agentVersion, log, sleep, now }) {
  log.info(
    `enrolling this box as "${settings.boxName || "recorder box"}" for venue ${settings.venueId}`
  );
  const data = await enroll({ settings, api, agentVersion, log, sleep });
  const stored = {
    token: data.token,
    deviceId: data.device?.deviceId ?? null,
    venueId: data.venue?.venueId ?? null,
    name: data.device?.name ?? null,
    venueName: data.venue?.name ?? null,
    enrolledAt: new Date(now()).toISOString(),
  };
  await saveDevice(settings.dataDir, stored);
  log.info(`Enrolled as ${stored.name || "this box"} for ${stored.venueName || "the venue"}`);
  return { token: stored.token, source: "enrolled", device: stored };
}

/**
 * The token to use at start-up. → { token, source: "stored" | "enrolled", device }
 * Throws CredentialsError when a person has to act: the box was revoked
 * (`revoked: true`), or .env has values the API already refused / none at all.
 */
export async function resolveCredentials({
  settings,
  api,
  agentVersion,
  log,
  sleep,
  now = () => Date.now(),
}) {
  if (await loadRevoked(settings.dataDir)) {
    throw Object.assign(new CredentialsError(revokedMessage(settings.dataDir)), { revoked: true });
  }
  const stored = await loadStoredDevice(settings.dataDir);
  if (stored) return { token: stored.token, source: "stored", device: stored };
  if (!settings.enrollKey || !settings.venueId) {
    throw new CredentialsError(
      "This box isn't enrolled: set ENROLL_KEY and VENUE_ID in .env, then restart."
    );
  }
  if (await isRefused(settings.dataDir, settings.enrollKey, settings.venueId)) {
    throw new CredentialsError(
      `The API already refused this ENROLL_KEY / VENUE_ID — not sending them again. ${REFUSED_HINT}`
    );
  }
  return enrollAndSave({ settings, api, agentVersion, log, sleep, now });
}

/**
 * BUG-037: tells a real revocation from a passing refusal. `refused()` on each
 * TOKEN_INVALID answer → true once the API has refused the token for the whole
 * grace period; `accepted()` on any answer the token got through clears it.
 * The first refusal is kept in DATA_DIR, so a restart doesn't restart the
 * count — but a refusal after a quiet spell longer than the grace period
 * starts a new count (a stale one from days ago must not revoke at once).
 */
export class RevocationWatch {
  constructor({ dataDir, log, graceMs = REVOCATION_GRACE_MS, now = () => Date.now() }) {
    this.file = path.join(dataDir, SUSPECT_FILE);
    this.log = log;
    this.graceMs = graceMs;
    this.now = now;
    this.since = null;
    this.lastAt = null;
    this.loggedAt = 0;
  }

  async load() {
    const saved = await readJson(this.file, null).catch(() => null);
    if (Number.isFinite(saved?.since)) {
      this.since = saved.since;
      this.lastAt = Number.isFinite(saved.lastAt) ? saved.lastAt : saved.since;
    }
    return this;
  }

  /** The API refused the token (TOKEN_INVALID). → true when it counts as revoked. */
  async refused() {
    const now = this.now();
    if (this.since === null || now - this.lastAt > this.graceMs) this.since = now;
    this.lastAt = now;
    await writeJsonAtomic(this.file, { since: this.since, lastAt: now }).catch(() => {});
    const lasted = now - this.since;
    if (lasted >= this.graceMs) return true;
    if (now - this.loggedAt >= 60_000) {
      this.loggedAt = now;
      const left = Math.ceil((this.graceMs - lasted) / 60_000);
      this.log?.warn(
        `the API refuses this box's token — still recording; if it keeps refusing it for ${left} more min the box counts as revoked`
      );
    }
    return false;
  }

  /** A request got through with the token: any refusal so far was passing. */
  async accepted() {
    if (this.since === null) return;
    this.since = null;
    this.lastAt = null;
    this.loggedAt = 0;
    this.log?.info("the API accepts this box's token again");
    await fsp.rm(this.file, { force: true }).catch(() => {});
  }
}

/**
 * After the API refused the stored token for the grace period: forget it and the cached config (it holds
 * the venue's camera passwords), and write revoked.json so the box doesn't
 * enrol again by itself. → the message to log.
 */
export async function markRevoked({ settings, device = null, now = () => Date.now() }) {
  await forgetDevice(settings.dataDir);
  await fsp.rm(path.join(settings.dataDir, "config.json"), { force: true });
  await writeJsonAtomic(
    path.join(settings.dataDir, REVOKED_FILE),
    {
      revokedAt: new Date(now()).toISOString(),
      deviceId: device?.deviceId ?? null,
      name: device?.name ?? null,
    },
    0o600
  );
  await fsp.rm(path.join(settings.dataDir, SUSPECT_FILE), { force: true });
  return revokedMessage(settings.dataDir);
}
