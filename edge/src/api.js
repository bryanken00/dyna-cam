import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { isLoopbackHost, truncate } from "./util.js";

/** The API's code for an unknown or revoked device token (deviceAuth.middleware.js). */
const TOKEN_INVALID = "TOKEN_INVALID";

/**
 * CR-056: the venue's company is suspended on DGSports. A pause, never a revocation:
 * the box keeps its enrolment and cached config, finishes what it has, polls slowly
 * and goes on by itself once the company is active again.
 */
export const COMPANY_SUSPENDED = "COMPANY_SUSPENDED";
/** How often a suspended company's box asks again (the API's Retry-After, at least this). */
export const SUSPENDED_POLL_MS = 5 * 60_000;

/**
 * BUG-037: only the API's own "token invalid" can mean revoked — a bare 401
 * from a proxy, firewall or captive portal is a passing error.
 */
const isTokenRefusal = (res, envelope) =>
  res.status === 401 && envelope?.success === false && envelope?.code === TOKEN_INVALID;

/**
 * Error from the device API. `status` is the HTTP status, or 0 when the
 * request never got an answer (offline, DNS, timeout).
 */
export class ApiError extends Error {
  constructor(
    message,
    { status = 0, code = null, retryAfterMs = null, detail = null, data = null, cause } = {}
  ) {
    super(message, { cause });
    /** The API's own message, without the method/path prefix. */
    this.detail = detail ?? message;
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
    /** The envelope's `data` on an error answer (e.g. `receivedBytes` with a 409). */
    this.data = data;
  }

  get isNetwork() {
    return this.status === 0;
  }

  /** 404/409: the clip is gone or already finished — drop the job. */
  get isGone() {
    return this.status === 404 || this.status === 409;
  }

  /** CR-056: 403 COMPANY_SUSPENDED — pause and try again later (see SUSPENDED_POLL_MS). */
  get isSuspended() {
    return this.status === 403 && this.code === COMPANY_SUSPENDED;
  }

  /** Worth trying again later (network, timeout, rate limit, server error, a suspension). */
  get isRetryable() {
    return (
      this.status === 0 ||
      this.status === 401 ||
      this.status === 429 ||
      this.status >= 500 ||
      this.isSuspended
    );
  }
}

/** `Retry-After` in ms: seconds, or (CR-053) an HTTP date; null when absent or unreadable. */
export const parseRetryAfter = (value, now = Date.now()) => {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
};

/** Files → FormData, streamed from disk. Parts with no path are left out. */
async function multipart(parts) {
  const form = new FormData();
  let size = 0;
  for (const [field, file, type, name] of parts) {
    if (!file) continue;
    const blob = await fs.openAsBlob(file, { type });
    form.append(field, blob, name);
    size += blob.size;
  }
  return { form, size };
}

/** Upload timeout: the time the file takes at ~256 KB/s, between 2 and 15 min (the API's limit). */
export const uploadTimeoutMs = (bytes) =>
  Math.min(15 * 60_000, Math.max(120_000, Math.ceil(bytes / 256_000) * 1000));

/** fetch with a timeout covering the body too; network failures become ApiError (status 0). */
async function call(fetchImpl, url, init, timeoutMs, signal) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal });
    // The body is read inside the timeout too
    const body = init.raw ? Buffer.from(await res.arrayBuffer()) : await res.text();
    return { res, body };
  } catch (err) {
    let reason = err.cause?.code || err.cause?.message || err.message;
    if (timedOut) reason = `timed out after ${Math.round(timeoutMs / 1000)}s`;
    else if (signal?.aborted) reason = "aborted";
    throw new ApiError(`${init.method} ${new URL(url).pathname}: ${reason}`, { cause: err });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

const parseEnvelope = (text) => {
  try {
    return JSON.parse(text);
  } catch (_err) {
    return null;
  }
};

/** A non-2xx (or `success: false`) answer as an ApiError carrying the server's message. */
function envelopeError(method, pathname, res, envelope) {
  const message = envelope?.message || `HTTP ${res.status}`;
  return new ApiError(`${method} ${pathname}: ${message}`, {
    status: res.ok ? 502 : res.status,
    code: envelope?.code ?? null,
    detail: message,
    data: envelope?.data ?? null,
    retryAfterMs: parseRetryAfter(res.headers.get("retry-after")),
  });
}

/**
 * Whole-game videos (CR-006): the resumable, chunked upload under
 * /game-videos/:sessionVideoId. `request` is createApi's.
 */
function gameVideoCalls(request) {
  const gamePath = (id, action) => `/game-videos/${encodeURIComponent(id)}/${action}`;
  return {
    /**
     * Start or resume a game video's upload. The same `sizeBytes` again resumes;
     * a different one makes the server start over. → { receivedBytes, chunkBytes }
     */
    startGameUpload: (id, { sizeBytes, durationSeconds, gaps }, signal) =>
      request("POST", gamePath(id, "start"), {
        json: { sizeBytes, durationSeconds, gaps },
        timeoutMs: 30_000,
        signal,
      }),

    /**
     * Bytes [offset, offset + length) of the file. → { receivedBytes }. A 409
     * `OFFSET_MISMATCH` carries the server's `data.receivedBytes`.
     */
    putGameChunk: (id, offset, bytes, signal) =>
      request("PUT", gamePath(id, "chunk"), {
        query: { offset: String(offset) },
        raw: bytes,
        timeoutMs: uploadTimeoutMs(bytes.length),
        signal,
      }),

    /** All bytes are in: multipart with the optional `thumbnail` (image/jpeg). → { status: "Ready" } */
    async finishGameUpload(id, thumbnailPath, signal) {
      const { form } = await multipart([["thumbnail", thumbnailPath, "image/jpeg", "thumb.jpg"]]);
      return request("POST", gamePath(id, "finish"), { form, timeoutMs: 300_000, signal });
    },

    failGameVideo: (id, reason) =>
      request("POST", gamePath(id, "fail"), { json: { reason: truncate(reason, 255) } }),

    /**
     * CR-040: the box made the file and keeps it — where should it go?
     * → { drive: true, uploadUrl, chunkBytes, keepUntilMs } (a Google Drive
     * resumable session; the same one again unless `newSession`), or
     * { drive: false, reason, keepUntilMs } (no usable Drive: keep it here).
     */
    openDriveSession: (
      id,
      { sizeBytes, durationSeconds, gaps, newSession = false, watermarked = null },
      signal
    ) =>
      request("POST", gamePath(id, "drive-session"), {
        // CR-065: `watermarked` only when known (an API from before ignores it)
        json: {
          sizeBytes,
          durationSeconds,
          gaps,
          newSession,
          ...(typeof watermarked === "boolean" ? { watermarked } : {}),
        },
        timeoutMs: 60_000,
        signal,
      }),

    /** How much Google has, for the game page. → { receivedBytes } */
    reportDriveProgress: (id, uploadedBytes, signal) =>
      request("POST", gamePath(id, "progress"), { json: { uploadedBytes }, signal }),

    /** Google answered the last chunk with the file's ID. → { status: "Ready", driveUrl } */
    driveDone: (id, driveFileId, signal) =>
      request("POST", gamePath(id, "drive-done"), {
        json: { driveFileId },
        timeoutMs: 60_000,
        signal,
      }),

    /** The box removed its copy of a video it kept for Drive. */
    boxDeleted: (id) => request("POST", gamePath(id, "box-deleted")),
  };
}

/**
 * CR-040: a game video goes from the box straight to the court's Google Drive.
 * The API opens a resumable upload session (it holds the court's sign-in) and
 * hands the box its address; the address itself is the credential, so no
 * token is sent to Google. Never log the address — only its path.
 */
const DRIVE_BUSY_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded", "backendError"]);

/** The upload address, if the box will send a game there (https; plain http only on loopback, for tests). */
function driveUrl(uploadUrl) {
  let url = null;
  try {
    url = new URL(uploadUrl);
  } catch (_err) {
    // checked below
  }
  const usable =
    url &&
    (url.protocol === "https:" || (url.protocol === "http:" && isLoopbackHost(url.hostname)));
  if (!usable) {
    throw new ApiError("Drive upload: the API sent an unusable upload address", {
      status: 502,
      code: "DRIVE_BAD_URL",
    });
  }
  return url;
}

/** Google's error body → { message, reason } (both may be null). */
function googleError(text) {
  const body = parseEnvelope(text);
  const error = body?.error && typeof body.error === "object" ? body.error : null;
  return {
    message: typeof error?.message === "string" ? error.message : null,
    reason: error?.errors?.[0]?.reason ?? null,
  };
}

/**
 * One answer from a Drive upload session:
 * 200/201 → { done: true, fileId }; 308 → { done: false, receivedBytes }.
 * Errors are ApiErrors with a `DRIVE_*` code, never status 401 (that means a
 * revoked box): DRIVE_SESSION_EXPIRED (open a new session), DRIVE_BUSY (try
 * again later), DRIVE_REFUSED (Google won't take it: full, forbidden).
 */
export function driveAnswer(res, text) {
  if (res.status === 200 || res.status === 201) {
    const fileId = parseEnvelope(text)?.id;
    if (typeof fileId !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(fileId)) {
      throw new ApiError("Drive upload: Google answered without a file ID", {
        status: 502,
        code: "DRIVE_BUSY",
      });
    }
    return { done: true, fileId };
  }
  if (res.status === 308) {
    // "bytes=0-N": Google has N + 1 bytes; no Range header: none yet
    const match = /^bytes=0-(\d+)$/.exec(res.headers.get("range") || "");
    return { done: false, receivedBytes: match ? Number(match[1]) + 1 : 0 };
  }
  const { message, reason } = googleError(text);
  const fail = (status, code, words = message || `HTTP ${res.status}`) =>
    new ApiError(`Drive upload: ${words}`, {
      status,
      code,
      detail: words,
      retryAfterMs: parseRetryAfter(res.headers.get("retry-after")),
    });
  if ([401, 404, 410].includes(res.status)) throw fail(410, "DRIVE_SESSION_EXPIRED");
  if (res.status === 403 && reason === "storageQuotaExceeded") {
    throw fail(403, "DRIVE_REFUSED", "the court's Google Drive is full");
  }
  if (
    res.status === 429 ||
    res.status === 408 ||
    res.status >= 500 ||
    DRIVE_BUSY_REASONS.has(reason)
  ) {
    throw fail(res.status >= 500 ? res.status : 429, "DRIVE_BUSY");
  }
  throw fail(res.status, "DRIVE_REFUSED");
}

/** The PUTs of a Google Drive resumable upload (no Authorization header). */
function driveCalls(fetchImpl, userAgent) {
  async function put(uploadUrl, contentRange, body, timeoutMs, signal) {
    const url = driveUrl(uploadUrl);
    const { res, body: text } = await call(
      fetchImpl,
      url,
      {
        method: "PUT",
        headers: { "User-Agent": userAgent, "Content-Range": contentRange },
        body,
      },
      timeoutMs,
      signal
    );
    return driveAnswer(res, text);
  }
  return {
    /** Where is Google? An empty PUT with Content-Range "bytes STAR/size". */
    driveUploadStatus: (uploadUrl, sizeBytes, signal) =>
      put(uploadUrl, `bytes */${sizeBytes}`, Buffer.alloc(0), 30_000, signal),

    /** Bytes [offset, offset + length) of a `sizeBytes` file. */
    putDriveChunk: (uploadUrl, offset, bytes, sizeBytes, signal) =>
      put(
        uploadUrl,
        `bytes ${offset}-${offset + bytes.length - 1}/${sizeBytes}`,
        bytes,
        uploadTimeoutMs(bytes.length),
        signal
      ),
  };
}

/**
 * Client for /api/v1/device. Every response is `{ success, message, data }`;
 * each method returns `data` and throws ApiError otherwise.
 *
 * The token can be set later (`setToken`, after enrolling). `onUnauthorized` is
 * called on a 401 from a device route that is the API's own envelope with code
 * TOKEN_INVALID (BUG-037: never a bare 401), `onAuthorized` on every answer the
 * token got through; index.js decides when refusals add up to a revocation.
 */
export function createApi({
  apiUrl,
  deviceToken = null,
  userAgent,
  fetchImpl = globalThis.fetch,
  onUnauthorized = null,
}) {
  const base = `${apiUrl}/api/v1/device`;
  const apiOrigin = new URL(apiUrl).origin;
  let token = deviceToken;
  const hooks = { onUnauthorized, onAuthorized: null };
  const headersFor = (auth = true) => ({
    ...(auth && token ? { Authorization: `Device ${token}` } : {}),
    "User-Agent": userAgent,
    Accept: "application/json",
  });

  async function request(
    method,
    pathname,
    { query, json, form, raw, timeoutMs = 15_000, signal, root = base, auth = true } = {}
  ) {
    const url = new URL(root + pathname);
    for (const [key, value] of Object.entries(query || {})) url.searchParams.set(key, value);
    const headers = headersFor(auth);
    let body;
    if (json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(json);
    } else if (form) {
      body = form; // fetch sets the multipart boundary
    } else if (raw) {
      headers["Content-Type"] = "application/octet-stream";
      body = raw;
    }

    const { res, body: text } = await call(
      fetchImpl,
      url,
      { method, headers, body },
      timeoutMs,
      signal
    );
    const envelope = parseEnvelope(text);
    if (!res.ok || !envelope || envelope.success === false) {
      if (auth && isTokenRefusal(res, envelope)) hooks.onUnauthorized?.();
      throw envelopeError(method, pathname, res, envelope);
    }
    if (auth && token) hooks.onAuthorized?.();
    return envelope.data ?? {};
  }

  const clipPath = (clipId, action) => `/clips/${encodeURIComponent(clipId)}/${action}`;

  return {
    setToken(next) {
      token = next;
    },

    set onUnauthorized(fn) {
      hooks.onUnauthorized = fn;
    },
    /** After every answer the token got through (BUG-037: clears a refusal). */
    set onAuthorized(fn) {
      hooks.onAuthorized = fn;
    },

    /**
     * Enrol with the shared ENROLL_KEY (no Authorization header).
     * → { token, device: { deviceId, name }, venue: { venueId, name } }
     */
    enroll: ({ enrollKey, venueId, name, agentVersion }) =>
      request("POST", "/enroll", {
        root: `${apiUrl}/api/v1/pair`,
        auth: false,
        json: { enrollKey, venueId, ...(name ? { name } : {}), agentVersion },
      }),

    getConfig: (signal) => request("GET", "/config", { signal }),

    heartbeat: (payload) => request("POST", "/heartbeat", { json: payload }),

    /** Long-poll: the server holds the request up to `wait` seconds. */
    getJobs: (wait, signal) =>
      request("GET", "/jobs", { query: { wait }, timeoutMs: (wait + 15) * 1000, signal }),

    /** CR-055: { scope, message, count, agentVersion } — one of the box's own errors (errorReport.js) */
    reportError: (report) => request("POST", "/errors", { json: report, timeoutMs: 10_000 }),

    claimClip: (clipId) => request("POST", clipPath(clipId, "processing")),

    failClip: (clipId, reason) =>
      request("POST", clipPath(clipId, "fail"), { json: { reason: truncate(reason, 255) } }),

    /** Camera-setup preview: multipart `snapshot` (image/jpeg, ≤ 3 MB); `?camera=2` for camera 2. */
    async uploadSnapshot(courtId, jpegPath, camera = 1) {
      const { form } = await multipart([["snapshot", jpegPath, "image/jpeg", "snapshot.jpg"]]);
      const pathname = `/courts/${encodeURIComponent(courtId)}/snapshot`;
      const query = camera === 2 ? { camera: "2" } : undefined;
      return request("POST", pathname, { form, query, timeoutMs: 60_000 });
    },

    /** multipart: `video` (video/mp4, *.mp4, required), `thumbnail` (image/jpeg, *.jpg). */
    async uploadClip(clipId, files, signal) {
      const { form, size } = await multipart([
        ["video", files.videoPath, "video/mp4", "clip.mp4"],
        ["thumbnail", files.thumbnailPath, "image/jpeg", "thumbnail.jpg"],
      ]);
      return request("POST", clipPath(clipId, "upload"), {
        form,
        timeoutMs: uploadTimeoutMs(size),
        signal,
      });
    },

    ...gameVideoCalls(request),

    ...driveCalls(fetchImpl, userAgent),

    /**
     * Download a file the API linked to (the signed logo path is RELATIVE to
     * API_URL). The device token is only sent to the API's own origin.
     */
    async downloadFile(link, destPath, { maxBytes = 10 * 1024 * 1024 } = {}) {
      const url = new URL(link, `${apiUrl}/`);
      const headers =
        url.origin === apiOrigin ? { ...headersFor(), Accept: "*/*" } : { "User-Agent": userAgent };
      const { res, body } = await call(
        fetchImpl,
        url,
        { method: "GET", headers, raw: true },
        30_000
      );
      if (!res.ok) {
        throw new ApiError(`GET ${url.pathname}: HTTP ${res.status}`, { status: res.status });
      }
      if (body.length === 0 || body.length > maxBytes) {
        throw new ApiError(`GET ${url.pathname}: unexpected size ${body.length} bytes`, {
          status: 502,
        });
      }
      await fsp.mkdir(path.dirname(destPath), { recursive: true });
      await fsp.writeFile(destPath, body);
      return destPath;
    },
  };
}
