import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  loadTimeline,
  readSegmentEntries,
  retentionWindows,
  RUN_FILE,
  SEGMENT_LIST,
  segmentStartMs,
  segmentsToPrune,
} from "./segments.js";
import { MediaProbe } from "./camera.js";
import { trackChild } from "./ffmpeg.js";
import { dirSizeBytes, diskLevels } from "./health.js";
import { parseLogLine } from "./stream.js";
import {
  CAM2_SUFFIX,
  cameraDirName,
  courtDirName,
  expBackoffMs,
  maskCredentials,
  noteDiskError,
  registerUrlPassword,
  safeId,
  truncate,
  writeJsonAtomic,
} from "./util.js";

const MB = 1024 ** 2;
const gb = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
/** CR-053: the disk is checked this often (statfs is cheap). */
export const DISK_CHECK_MS = 5000;
/** While the disk stays critical, what was freed is logged at most this often. */
const FREED_LOG_MS = 60_000;
/** Write rate = bytes of the segments closed in this last stretch. */
const WRITE_RATE_WINDOW_MS = 60_000;
/** ffmpeg's words for a disk that can't take more (the recorder writes no JSON of its own). */
const DISK_ERROR_LINE = /no space left on device|read-only file system|disk quota exceeded/i;

/**
 * BUG-040: a camera's refused sign-ins in a row and when the next try is
 * allowed, kept in its buffer folder so a restart (or a pm2 crash loop) doesn't
 * sign in again at once and lock a Tapo for good. Tied to the camera address
 * (as a hash): a new address or password starts over.
 */
export const REFUSALS_FILE = "refusals.json";
const addressKey = (url) =>
  crypto
    .createHash("sha256")
    .update(String(url ?? ""))
    .digest("hex")
    .slice(0, 16);

/**
 * The rolling buffer: one ffmpeg per court stream-copies the camera's video
 * into short MPEG-TS segments named by the epoch second they started
 * (`<dir>/1763350000.ts`). Video is NEVER re-encoded here — that is what keeps
 * six courts on one small box. Audio is transcoded to AAC because cameras such
 * as the Tapo C200 send G.711 (pcm_alaw), which MPEG-TS stores as unplayable
 * `bin_data` when stream-copied.
 *
 * A court can have two cameras (PLAN-002 §7): each gets its own recorder and
 * folder — `buffer/<safeId(courtId)>` for camera 1, `buffer/<safeId(courtId)>~cam2`
 * for camera 2 (`~` never appears in a safeId, so no court can collide with it).
 * Streams are never an output of the recorder (restream.js reads the live view).
 */

const RESTART_BASE_MS = 2_000;
const RESTART_MAX_MS = 30_000; // Wi-Fi cameras drop out; never wait longer than this
const MINUTE_MS = 60_000;
/**
 * BUG-002: a camera that rejects the sign-in is retried slowly. Every attempt
 * is another sign-in: quick retries with a wrong password are what make a Tapo
 * camera lock itself ("400 Server is locked"), and a locked camera counts every
 * retry, so it never unlocks. A changed camera address still restarts at once
 * (RecorderManager), so fixing the password doesn't wait for these.
 */
const REFUSED_DELAYS_MS = {
  auth: [2 * MINUTE_MS, 5 * MINUTE_MS, 10 * MINUTE_MS, 15 * MINUTE_MS],
  locked: [5 * MINUTE_MS, 10 * MINUTE_MS, 15 * MINUTE_MS],
};
const STABLE_RUN_MS = 60_000; // a run this long resets the backoff
const STALL_MS = 20_000; // no new video for this long → kill and reconnect
const CONNECT_GRACE_MS = 30_000;
const RTSP_TIMEOUT_US = "10000000"; // 10 s socket timeout: a stalled stream exits instead of hanging

/**
 * BUG-004: Windows' C runtime strftime has no `%s` (epoch seconds), so
 * `-strftime 1` + `%s.ts` makes ffmpeg open a segment named '' and exit. There
 * the segment muxer's own counter names the files instead, starting at
 * `nextSegmentNumber` — still `<epoch-like>.ts`, never going back.
 */
export const STRFTIME_EPOCH = process.platform !== "win32";

/**
 * First file number for a counter-named run: the current epoch second, or one
 * past the newest segment already in the folder if that is higher (a counter
 * run's names lag the clock, but a restart must never reuse or go below one).
 */
export function nextSegmentNumber(names, nowMs) {
  let next = Math.floor(nowMs / 1000);
  for (const name of names) {
    const match = /^(\d{9,11})\.ts$/.exec(name);
    if (match) next = Math.max(next, Number(match[1]) + 1);
  }
  return next;
}

/**
 * BUG-053: an ffmpeg expression (av_expr, for `setts` and `asetpts`) that gives
 * a stream steady timestamps again.
 *
 * With video AND sound, ffmpeg's RTSP reader re-times each stream from the
 * camera's RTCP sender reports. A Tapo's reports disagree with its frames by
 * ~0.4 s, so about every half second the clock jumps ±0.4 s: a dozen frames
 * pile onto one moment, then one is held (the "flicker"), and the sound skips.
 * The camera's own frame-to-frame steps are clean (a video-only recording is
 * smooth), so the output is those steps — a jump (≤ 0 or ≥ `jumpSeconds`)
 * replaced by the previous step — plus a slowly averaged offset to the
 * reader's clock, which keeps picture and sound on its long-term time and so
 * in step with each other. The average is a running mean at first, then
 * `averageSeconds` long, and moves by at most `slew` of a step per packet. An
 * offset `resyncSeconds` past the average (a real stall) is followed at once.
 * A stream without jumps comes out as it went in.
 *
 * `ts` is the variable to repair (`DTS`, `PTS`), `missing` the test for "no
 * timestamp" (setts: eq(TS,NOPTS); asetpts: isnan(PTS)) — passed through.
 * Registers: 0 timeline · 1 last input · 2 step · 3 average offset · 4 count ·
 * 5 this step · 6 this offset. Each expression keeps its own registers.
 */
export function steadyTimestampExpr(
  ts,
  {
    missing = `eq(${ts},NOPTS)`,
    averageSeconds = 20,
    jumpSeconds = 0.25,
    resyncSeconds = 1.5,
    slew = 0.03,
  } = {}
) {
  return [
    `if(${missing},${ts},`,
    `if(eq(ld(4),0),st(4,1);st(0,${ts});st(1,${ts});st(2,0);st(3,0);${ts},`,
    `st(5,${ts}-ld(1));st(1,${ts});`,
    `if(gt(ld(5),0)*lt(ld(5)*TB,${jumpSeconds}),st(2,ld(5)));`,
    `st(0,ld(0)+ld(2));st(4,ld(4)+1);`,
    `st(6,${ts}-ld(0));`,
    `if(gt(abs(ld(6)-ld(3))*TB,${resyncSeconds}),st(0,${ts}-ld(3));st(6,ld(3)));`,
    `st(3,ld(3)+clip((ld(6)-ld(3))*max(1/ld(4),ld(2)*TB/${averageSeconds}),-${slew}*ld(2),${slew}*ld(2)));`,
    `ld(0)+ld(3)))`,
  ].join("");
}

/**
 * BUG-053: the recorder's video bitstream filter (stream copy, no re-encode).
 * The decode clock (DTS) is repaired; PTS keeps its distance to it, so a
 * camera that sends B-frames keeps its frame order.
 */
export const STEADY_VIDEO_BSF =
  `setts=dts='${steadyTimestampExpr("DTS")}'` +
  `:pts='if(eq(DTS,NOPTS),PTS,st(9,${steadyTimestampExpr("DTS")});if(eq(PTS,NOPTS),PTS,PTS-DTS+ld(9)))'`;

/**
 * BUG-053: the recorder's audio filter, before the AAC encoder: the same
 * repair, then aresample keeps the sound gap-free while the average moves.
 */
export const STEADY_AUDIO_FILTER = `asetpts='${steadyTimestampExpr("PTS", { missing: "isnan(PTS)" })}',aresample=async=1000`;

/**
 * ffmpeg arguments for one camera's recorder. segments.csv lists each closed
 * segment's content start/end; segments.js turns those into wall-clock times.
 * `startNumber` (a number) names segments by counter from there (`%d.ts`, Windows);
 * null names them by the epoch second they opened (`-strftime 1` + `%s.ts`).
 * Timestamps are made steady (BUG-053: STEADY_VIDEO_BSF, STEADY_AUDIO_FILTER) —
 * still the camera's own steps, never the wall clock.
 */
export function buildRecordArgs({
  rtspUrl,
  outDir,
  segmentSeconds,
  recordAudio = true,
  ffmpegMajor = 99,
  startNumber = null,
}) {
  const naming = Number.isInteger(startNumber)
    ? { opts: ["-segment_start_number", String(startNumber)], pattern: "%d.ts" }
    : { opts: ["-strftime", "1"], pattern: "%s.ts" };
  // BUG-053: steady timestamps (setts needs ffmpeg ≥ 4.4; 4.x boxes keep the old way)
  const steady = ffmpegMajor >= 5;
  return [
    "-hide_banner",
    "-nostdin",
    "-nostats",
    "-loglevel",
    "level+warning",
    "-y",
    "-rtsp_transport",
    "tcp",
    // ffmpeg ≥ 5: -timeout is the socket I/O timeout (µs). In 4.x it meant
    // "listen for incoming connections", so 4.x gets -stimeout instead.
    ffmpegMajor >= 5 ? "-timeout" : "-stimeout",
    RTSP_TIMEOUT_US,
    "-i",
    rtspUrl,
    "-map",
    "0:v:0",
    ...(recordAudio
      ? [
          "-map",
          "0:a?",
          ...(steady ? ["-af", STEADY_AUDIO_FILTER] : []),
          "-c:a",
          "aac",
          "-b:a",
          "64k",
        ]
      : ["-an"]),
    "-c:v",
    "copy",
    ...(steady ? ["-bsf:v", STEADY_VIDEO_BSF] : []),
    "-f",
    "segment",
    "-segment_time",
    String(segmentSeconds),
    "-segment_format",
    "mpegts",
    "-segment_list",
    path.join(outDir, SEGMENT_LIST),
    "-segment_list_type",
    "csv",
    "-segment_list_size",
    "100",
    "-reset_timestamps",
    "1",
    ...naming.opts,
    path.join(outDir, naming.pattern),
  ];
}

/**
 * What kind of failure ffmpeg's last stderr line shows:
 * "auth" (wrong username/password), "locked" (the camera refuses everyone —
 * a Tapo answers "400 Server is locked", which ffmpeg prints as "Server
 * returned 400 Bad Request"), "notFound", "unreachable" or "other".
 */
export function failureKind(line) {
  const text = String(line || "");
  if (/\b401\b|unauthori[sz]ed/i.test(text)) return "auth";
  if (/\b400\b|server is locked|\blocked\b/i.test(text) && !/\b404\b/.test(text)) {
    return "locked";
  }
  if (
    /\b404\b|not found|method describe failed/i.test(text) &&
    /rtsp|describe|stream/i.test(text)
  ) {
    return "notFound";
  }
  if (
    /timed out|timeout|connection refused|no route to host|network is unreachable|host is down|connection reset|end of file|i\/o error|broken pipe/i.test(
      text
    )
  ) {
    return "unreachable";
  }
  return "other";
}

/**
 * How long to wait before reconnecting after the `attempt`-th failure in a
 * row. A refused sign-in waits minutes (BUG-002); anything else is a camera
 * that dropped out and comes back after 2 s, doubling, at most 30 s.
 */
export function restartDelayMs(kind, attempt) {
  const steps = REFUSED_DELAYS_MS[kind];
  if (steps) return steps[Math.min(Math.max(1, attempt), steps.length) - 1];
  return expBackoffMs(attempt, RESTART_BASE_MS, RESTART_MAX_MS);
}

const inMinutes = (ms) => {
  const minutes = Math.round(ms / MINUTE_MS);
  return minutes === 1 ? "1 min" : `${minutes} min`;
};

/**
 * Turn ffmpeg's last stderr line into something staff can act on (heartbeat
 * message). `retryInMs`, when given, says when the box tries again.
 */
export function describeFailure(line, retryInMs = null) {
  const text = maskCredentials(String(line || "")).trim();
  const kind = failureKind(text);
  const again = retryInMs ? ` The box tries again in ${inMinutes(retryInMs)}.` : "";
  if (kind === "auth") {
    return truncate(
      "Camera rejected the username/password — check the camera account in the RTSP URL " +
        `(saving the court's camera retries at once).${again}`
    );
  }
  if (kind === "locked") {
    return truncate(
      "The camera is locked: it refuses everyone after too many failed sign-ins. Restart the " +
        "camera (unplug it for 10 s, or Tapo app → Restart), then restart the recorder box to " +
        `connect at once.${again}`
    );
  }
  if (kind === "notFound") {
    return "Camera stream not found — check the RTSP path (Tapo: /stream1)";
  }
  if (kind === "unreachable") {
    return truncate(`Camera not reachable — check Wi-Fi/power (${text})`);
  }
  return truncate(text ? `Recorder stopped: ${text}` : "Recorder stopped unexpectedly");
}

/**
 * One camera → one ffmpeg, restarted with backoff whenever it exits or stalls.
 * `court` = { courtId, name, camera (1|2), cameraRtspUrl, cameraVersion }.
 */
export class CourtRecorder {
  constructor({
    court,
    dir,
    settings,
    ffmpegMajor,
    log,
    spawnImpl = spawn,
    strftimeEpoch = STRFTIME_EPOCH,
  }) {
    this.strftimeEpoch = strftimeEpoch;
    this.court = court;
    this.courtId = court.courtId;
    this.camera = court.camera === 2 ? 2 : 1;
    this.name = court.name;
    this.rtspUrl = court.cameraRtspUrl;
    registerUrlPassword(this.rtspUrl);
    // The court config this recorder runs with: echoed in the heartbeat so the
    // setup page can tell a report about a new camera address from an old one
    this.cameraVersion = court.cameraVersion ?? null;
    this.createdAt = Date.now();
    this.dir = dir;
    this.settings = settings;
    this.ffmpegMajor = ffmpegMajor;
    this.log = log;
    this.spawnImpl = spawnImpl;
    this.child = null;
    this.state = "starting";
    this.message = "Connecting to camera";
    this.failures = 0;
    this.stopping = false;
    this.restartTimer = null;
    this.startedAt = 0;
    this.lastVideoAt = 0;
    this.lastStderr = "";
    // CR-053: closed segments are stat'ed once; size on disk and recent write rate
    this.entryCache = new Map();
    this.bufferBytes = 0;
    this.writeBytesPerSec = 0;
  }

  /** "Court 1" or "Court 1 camera 2", for logs. */
  get who() {
    const name = this.name || this.courtId;
    return this.camera === 2 ? `${name} camera 2` : name;
  }

  get label() {
    return `${this.who} (${maskCredentials(this.rtspUrl)})`;
  }

  /** Every stderr line: masked first, then kept as the last error. */
  onStderrLine(raw) {
    const parsed = parseLogLine(maskCredentials(raw));
    if (parsed.level === null || ["error", "fatal", "panic"].includes(parsed.level)) {
      this.lastStderr = parsed.text;
    }
    // CR-053: the heartbeat's last disk-write error
    if (DISK_ERROR_LINE.test(parsed.text)) noteDiskError(`${this.who}: ${parsed.text}`);
  }

  start() {
    fs.mkdirSync(this.dir, { recursive: true });
    this.killStale();
    const held = this.readRefusals();
    if (held) {
      this.refusals = held.refusals;
      const wait = held.notBefore - Date.now();
      if (wait > 0) {
        this.state = "error";
        this.message = held.message || "The camera refused the sign-in";
        this.nextRestartDelayMs = wait;
        this.log.warn(
          `${this.who} refused the sign-in before this restart — waiting ${Math.round(wait / 1000)}s before trying again`
        );
        this.restartTimer = setTimeout(() => {
          this.restartTimer = null;
          this.mergeIndex().finally(() => this.spawn());
        }, wait);
        return;
      }
    }
    // A list left by the previous run is truncated by the next ffmpeg: merge it first
    this.mergeIndex().finally(() => this.spawn());
  }

  get refusalsFile() {
    return path.join(this.dir, REFUSALS_FILE);
  }

  /** The refusals saved by an earlier run for this same address, or null. */
  readRefusals() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.refusalsFile, "utf8"));
      this.refusalsSaved = true; // cleared on the first good run, whatever it holds
      if (saved?.address !== addressKey(this.rtspUrl)) return null;
      if (!Number.isInteger(saved.refusals) || saved.refusals < 1) return null;
      return { ...saved, notBefore: Number(saved.notBefore) || 0 };
    } catch {
      return null;
    }
  }

  saveRefusals(delay) {
    this.refusalsSaved = true;
    writeJsonAtomic(this.refusalsFile, {
      address: addressKey(this.rtspUrl),
      refusals: this.refusals,
      notBefore: Date.now() + delay,
      message: this.message,
    }).catch((err) => this.log.warn(`could not save ${this.who}'s refused sign-ins`, err));
  }

  clearRefusals() {
    if (!this.refusalsSaved) return;
    this.refusalsSaved = false;
    fs.rm(this.refusalsFile, { force: true }, () => {});
  }

  /** Fold segments.csv into the index (see segments.js); `entries` saves reading the folder again. */
  mergeIndex(entries = null) {
    return loadTimeline(this.dir, { persist: true, entries }).catch((err) =>
      this.log.warn(`could not update the segment index for ${this.who}`, err)
    );
  }

  /** Counter start for this run (BUG-004), or null where strftime `%s` works. */
  startNumber() {
    if (this.strftimeEpoch) return null;
    let names = [];
    try {
      names = fs.readdirSync(this.dir);
    } catch (_err) {
      // no folder yet: start at the clock
    }
    return nextSegmentNumber(names, Date.now());
  }

  spawn() {
    if (this.stopping) return;
    const args = buildRecordArgs({
      rtspUrl: this.rtspUrl,
      outDir: this.dir,
      segmentSeconds: this.settings.segmentSeconds,
      recordAudio: this.settings.recordAudio,
      ffmpegMajor: this.ffmpegMajor,
      startNumber: this.startNumber(),
    });
    this.state = "starting";
    this.message = "Connecting to camera";
    this.startedAt = Date.now();
    this.lastStderr = "";
    // Rows of the segment list this ffmpeg writes belong to this run (segments.js)
    try {
      fs.writeFileSync(
        path.join(this.dir, RUN_FILE),
        JSON.stringify({ run: `run-${this.startedAt}` })
      );
    } catch (err) {
      this.log.warn("could not write the run file", err);
    }
    this.log.info(`starting recorder for ${this.label}`);
    this.spawnCount = (this.spawnCount ?? 0) + 1;
    const child = trackChild(
      this.spawnImpl(this.settings.ffmpegPath, args, {
        stdio: ["ignore", "ignore", "pipe"],
      })
    );
    this.child = child;
    if (child.pid) fs.writeFile(this.pidFile, String(child.pid), () => {});

    let partial = "";
    child.stderr?.on("data", (chunk) => {
      const lines = (partial + chunk).split(/\r?\n/);
      partial = lines.pop();
      for (const line of lines) if (line.trim()) this.onStderrLine(line);
    });
    child.on("error", (err) => {
      this.lastStderr = `cannot start ffmpeg: ${err.code || err.message}`;
    });
    child.on("close", (code, signal) => this.onExit(child, code, signal));
  }

  onExit(child, code, signal) {
    if (this.child !== child) return;
    this.child = null;
    fs.rm(this.pidFile, { force: true }, () => {});
    if (this.stopping) return;

    const ranMs = Date.now() - this.startedAt;
    this.failures = ranMs >= STABLE_RUN_MS ? 1 : this.failures + 1;
    // A stall (no video) is a drop-out, whatever the last line said
    const kind = this.stallMessage ? "unreachable" : failureKind(this.lastStderr);
    // Refused sign-ins count on their own, so a drop-out in between doesn't reset them
    this.refusals = kind === "auth" || kind === "locked" ? (this.refusals || 0) + 1 : 0;
    const delay = restartDelayMs(kind, this.refusals || this.failures);
    this.nextRestartDelayMs = delay;
    this.state = "error";
    if (!this.stallMessage) {
      this.message = describeFailure(this.lastStderr, this.refusals ? delay : null);
    }
    this.stallMessage = null;
    if (this.refusals) this.saveRefusals(delay);
    else this.clearRefusals();
    this.log.warn(
      `recorder for ${this.who} exited (${signal || `code ${code}`}): ${this.message}; restarting in ${Math.round(delay / 1000)}s`
    );
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.mergeIndex().finally(() => this.spawn());
    }, delay);
  }

  /** Called every few seconds: prune old segments, update status, catch a stalled stream. */
  async tick(now = Date.now(), keep = []) {
    const all = await readSegmentEntries(this.dir, { cache: this.entryCache });
    const pruned = await pruneEntries(this.dir, all, now, this.settings.bufferSeconds * 1000, keep);
    const entries = pruned.size ? all.filter((e) => !pruned.has(e.name)) : all;
    this.measure(entries, now);
    if (this.child) await this.mergeIndex(entries);
    const newest = entries.reduce((max, e) => Math.max(max, e.mtimeMs), 0);
    if (newest > this.startedAt) this.lastVideoAt = newest;
    if (!this.child) return;

    const fresh = this.lastVideoAt > this.startedAt && now - this.lastVideoAt < STALL_MS;
    if (fresh) {
      if (this.state !== "ok") this.log.info(`recording ${this.who}`);
      this.state = "ok";
      this.message = "Recording";
      this.refusals = 0; // signed in fine: a later refusal starts the slow retries over
      this.clearRefusals();
      this.failures = now - this.startedAt >= STABLE_RUN_MS ? 0 : this.failures;
      return;
    }
    const since = Math.max(this.startedAt, this.lastVideoAt);
    const limit = this.lastVideoAt > this.startedAt ? STALL_MS : CONNECT_GRACE_MS;
    if (now - since >= limit) {
      const seconds = Math.round((now - since) / 1000);
      this.stallMessage = true;
      this.message = `Camera not reachable — no video for ${seconds}s, check Wi-Fi/power`;
      this.log.warn(`no video from ${this.who} for ${seconds}s — reconnecting`);
      this.child.kill("SIGKILL");
    }
  }

  /** CR-053: what this camera's buffer takes on disk, and its write rate (the last minute). */
  measure(entries, now = Date.now()) {
    let total = 0;
    let recent = 0;
    for (const entry of entries) {
      total += entry.size || 0;
      if (entry.mtimeMs > now - WRITE_RATE_WINDOW_MS) recent += entry.size || 0;
    }
    this.bufferBytes = total;
    this.writeBytesPerSec = recent / (WRITE_RATE_WINDOW_MS / 1000);
  }

  status() {
    return {
      courtId: this.courtId,
      camera: this.camera,
      status: this.state,
      message: truncate(this.message, 255),
      ...(this.cameraVersion ? { cameraVersion: this.cameraVersion } : {}),
    };
  }

  get pidFile() {
    return path.join(this.dir, "ffmpeg.pid");
  }

  /** After a hard crash (OOM, SIGKILL) the old ffmpeg may still write here — Linux only. */
  killStale() {
    try {
      const pid = Number(fs.readFileSync(this.pidFile, "utf8"));
      const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8");
      if (pid > 1 && cmdline.includes("ffmpeg") && cmdline.includes(this.dir)) {
        process.kill(pid, "SIGKILL");
        this.log.warn(`killed a leftover recorder (pid ${pid}) for ${this.who}`);
      }
    } catch (_err) {
      // no pid file, process gone, or no /proc (macOS)
    }
  }

  /** SIGTERM (ffmpeg closes the current segment cleanly), SIGKILL after 5 s. */
  stop() {
    this.stopping = true;
    clearTimeout(this.restartTimer);
    const child = this.child;
    if (!child) return Promise.resolve();
    return new Promise((resolve) => {
      const force = setTimeout(() => child.kill("SIGKILL"), 5000);
      child.once("close", () => {
        clearTimeout(force);
        resolve();
      });
      child.kill("SIGTERM");
    });
  }

  killSync() {
    this.stopping = true;
    clearTimeout(this.restartTimer);
    this.child?.kill("SIGKILL");
  }
}

/** Age-prune a folder → the names removed. */
async function pruneEntries(dir, entries, now, bufferMs, keep) {
  const removed = new Set();
  for (const name of segmentsToPrune(entries, now, bufferMs, keep)) {
    await fsp.rm(path.join(dir, name), { force: true });
    removed.add(name);
  }
  return removed;
}

/**
 * CR-053: when the disk is critical, which plain-buffer segments to delete to
 * free `needBytes`, oldest first across every camera folder:
 * [{ dir, name, size }]. Never a segment inside a kept game window (`keep`),
 * never one newer than `protectMs` (the live view and a clip still need it),
 * never a folder's newest file (being written).
 * `folders` = [{ dir, entries, keep }].
 */
export function segmentsToFree(folders, needBytes, { nowMs, protectMs }) {
  const candidates = [];
  for (const { dir, entries, keep = [] } of folders) {
    const newest = entries.reduce(
      (a, b) => (a === null || segmentStartMs(b.name) > segmentStartMs(a) ? b.name : a),
      null
    );
    for (const entry of entries) {
      const startMs = segmentStartMs(entry.name);
      if (startMs === null || entry.name === newest || entry.mtimeMs >= nowMs - protectMs) continue;
      if (keep.some((w) => startMs < w.toMs && entry.mtimeMs > w.fromMs)) continue;
      candidates.push({ dir, name: entry.name, size: entry.size || 0, mtimeMs: entry.mtimeMs });
    }
  }
  candidates.sort((a, b) => a.mtimeMs - b.mtimeMs);
  const chosen = [];
  let freed = 0;
  for (const candidate of candidates) {
    if (freed >= needBytes) break;
    chosen.push({ dir: candidate.dir, name: candidate.name, size: candidate.size });
    freed += candidate.size;
  }
  return chosen;
}

/** The cameras of a /config court: camera 1, plus camera 2 when it has an address. */
export function courtCameras(court) {
  const cams = [];
  if (court.cameraRtspUrl) {
    cams.push({
      courtId: court.courtId,
      name: court.name,
      camera: 1,
      cameraRtspUrl: court.cameraRtspUrl,
      cameraVersion: court.cameraVersion ?? null,
    });
  }
  if (court.camera2RtspUrl) {
    cams.push({
      courtId: court.courtId,
      name: court.name,
      camera: 2,
      cameraRtspUrl: court.camera2RtspUrl,
      cameraVersion: court.camera2Version ?? null,
    });
  }
  return cams;
}

/** Map key of a court camera's recorder. */
export const cameraKey = (courtId, camera = 1) =>
  camera === 2 ? `${courtId}${CAM2_SUFFIX}` : courtId;

/** All court cameras of the venue: starts/stops/restarts recorders as /config changes. */
export class RecorderManager {
  constructor({ dataDir, settings, ffmpegMajor, log, spawnImpl = spawn }) {
    this.root = path.join(dataDir, "buffer");
    this.settings = settings;
    this.ffmpegMajor = ffmpegMajor;
    this.log = log;
    this.spawnImpl = spawnImpl;
    this.recorders = new Map(); // cameraKey → CourtRecorder
    this.timer = null;
    this.diskTimer = null;
    this.sessions = [];
    this.dataDir = dataDir;
    // CR-053: critical = free space under the critical level (frees space);
    // emergency = under the emergency level (game footage no longer kept)
    this.disk = {
      lowWarnedAt: 0,
      critical: false,
      emergency: false,
      freeBytes: null,
      totalBytes: null,
    };
    this.orphanBytes = 0;
    // CR-053: called (not awaited by recording) when the disk is critical — the
    // kept game videos' cleanup (index.js wires VideoStore.freeDiskNow)
    this.onDiskCritical = null;
    this.statfs = fsp.statfs;
    // What each camera really sends, read from its latest closed segment (camera.js)
    this.media = new MediaProbe({ ffprobePath: settings.ffprobePath });
  }

  newRecorder(cam) {
    return new CourtRecorder({
      court: cam,
      dir: this.courtDir(cam.courtId, cam.camera),
      settings: this.settings,
      ffmpegMajor: this.ffmpegMajor,
      log: this.log,
      spawnImpl: this.spawnImpl,
    });
  }

  /** Sessions from /config: their footage outlives the rolling buffer (segments.js). */
  setSessions(sessions) {
    const list = Array.isArray(sessions) ? sessions : [];
    const ids = (l) => l.map((s) => `${s.sessionId}:${s.startMs}:${s.endMs}`).join(",");
    if (ids(list) !== ids(this.sessions) && list.length) {
      this.log.info(
        `${list.length} session(s) listed — their footage is kept until the API stops listing them (game videos uploaded)`
      );
    }
    this.sessions = list;
  }

  /**
   * Kept windows for a buffer folder (either camera's); none below the
   * emergency disk level (live recording first).
   */
  keepFor(dirName) {
    if (this.disk.emergency) return [];
    return this.sessionWindows(dirName);
  }

  /** The sessions' kept windows for a buffer folder, whatever the disk. */
  sessionWindows(dirName) {
    const court = courtDirName(dirName);
    const courtIds = [...new Set(this.sessions.map((s) => s.courtId))].filter(
      (id) => safeId(id) === court
    );
    return courtIds.flatMap((id) => retentionWindows(this.sessions, id));
  }

  /** Bytes per second all cameras wrote over the last minute. */
  writeBytesPerSec() {
    let rate = 0;
    for (const recorder of this.recorders.values()) rate += recorder.writeBytesPerSec || 0;
    return rate;
  }

  /** CR-053: the current critical / emergency levels in bytes (health.js diskLevels). */
  diskLevels() {
    return diskLevels({
      totalBytes: this.disk.totalBytes,
      writeBytesPerSec: this.writeBytesPerSec(),
      percent: this.settings.diskCriticalPercent ?? 5,
      overrideMb: this.settings.diskCriticalMb ?? null,
    });
  }

  /** CR-053: the heartbeat's disk fields (health.js sampleHealth `diskReport`). */
  diskReport() {
    let buffer = this.orphanBytes;
    for (const recorder of this.recorders.values()) buffer += recorder.bufferBytes || 0;
    const report = {
      bufferMb: Math.floor(buffer / MB),
      writeKbps: Math.round(this.writeBytesPerSec() / 1024),
      diskCritical: this.disk.critical,
    };
    if (Number.isFinite(this.disk.totalBytes)) {
      report.diskCriticalMb = Math.round(this.diskLevels().criticalBytes / MB);
    }
    return report;
  }

  async freeSpace() {
    try {
      const stats = await this.statfs(this.root);
      return {
        free: Number(stats.bavail) * Number(stats.bsize),
        total: Number(stats.blocks) * Number(stats.bsize),
      };
    } catch (_err) {
      return null;
    }
  }

  /**
   * Free space in DATA_DIR, every 5 s (CR-053): warn under DISK_WARN_GB. Under
   * the critical level (diskLevels) the kept videos' cleanup runs and the
   * oldest plain buffer is deleted by size until the disk is back above it;
   * under the emergency level game footage stops being kept too, so recording
   * can go on.
   */
  async checkDisk(now = Date.now()) {
    const space = await this.freeSpace();
    if (!space) return undefined;
    let { free } = space;
    this.disk.totalBytes = space.total;
    let levels = this.diskLevels();
    const critical = free < levels.criticalBytes;
    if (critical && !this.disk.critical) await this.logCritical(free, levels);
    if (critical) {
      // Kept videos first (already on Drive; others only in an emergency), then the buffer
      await this.onDiskCritical?.();
      const after = await this.freeSpace();
      if (after) free = after.free;
      levels = this.diskLevels();
      if (free < levels.criticalBytes)
        free += await this.freeBuffer(levels.criticalBytes - free, now);
    }
    const stillCritical = free < levels.criticalBytes;
    if (!stillCritical && this.disk.critical) {
      this.log.info(`${gb(free)} free again — the disk is no longer critical`);
    }
    this.disk.critical = stillCritical;
    const emergency = free < levels.emergencyBytes;
    if (emergency !== this.disk.emergency) {
      if (emergency) {
        this.log.error(
          `only ${gb(free)} free in DATA_DIR — game footage is no longer kept beyond the rolling buffer`
        );
      } else this.log.info(`${gb(free)} free — keeping game footage again`);
    }
    this.disk.emergency = emergency;
    this.disk.freeBytes = free;
    if (
      free < (this.settings.diskWarnGb ?? 2) * 1024 ** 3 &&
      now - this.disk.lowWarnedAt > 10 * 60_000
    ) {
      this.disk.lowWarnedAt = now;
      this.log.warn(`low disk: ${gb(free)} free in ${this.root}`);
    }
    return free;
  }

  /** What takes the space, once, when the disk goes critical. */
  async logCritical(free, levels) {
    const [jobs, videos] = await Promise.all([
      dirSizeBytes(path.join(this.dataDir, "jobs")),
      dirSizeBytes(path.join(this.dataDir, "videos")),
    ]);
    const { bufferMb } = this.diskReport();
    this.log.error(
      `disk critical: ${gb(free)} free, under ${gb(levels.criticalBytes)} — buffer ${gb(bufferMb * MB)}, ` +
        `jobs ${gb(jobs)}, kept game videos ${gb(videos)}; freeing space so recording goes on`
    );
  }

  /**
   * CR-053: delete the oldest plain-buffer segments (never a kept game
   * window, never the newest minute or so the live view and clips use) until
   * `needBytes` are freed. → bytes freed.
   */
  async freeBuffer(needBytes, now = Date.now()) {
    const protectMs = (Math.max(60, this.settings.liveDvrSeconds ?? 60) + 30) * 1000;
    const caches = new Map([...this.recorders.values()].map((r) => [r.dir, r.entryCache]));
    const names = await fsp.readdir(this.root).catch(() => []);
    const folders = [];
    for (const name of names) {
      const dir = path.join(this.root, name);
      const entries = await readSegmentEntries(dir, { cache: caches.get(dir) ?? null });
      if (entries.length) folders.push({ dir, entries, keep: this.sessionWindows(name) });
    }
    const chosen = segmentsToFree(folders, needBytes, { nowMs: now, protectMs });
    let freed = 0;
    const pending = this.freedLog ?? { count: 0, bytes: 0, folders: new Map(), loggedAt: 0 };
    this.freedLog = pending;
    for (const { dir, name, size } of chosen) {
      try {
        await fsp.rm(path.join(dir, name));
      } catch (_err) {
        continue; // already gone
      }
      freed += size;
      pending.count += 1;
      pending.bytes += size;
      const folder = path.basename(dir);
      pending.folders.set(folder, (pending.folders.get(folder) ?? 0) + 1);
    }
    if (now - pending.loggedAt < FREED_LOG_MS) return freed;
    if (pending.count) {
      const where = [...pending.folders].map(([dir, count]) => `${count} from ${dir}`).join(", ");
      this.log.error(
        `disk critical: removed the ${pending.count} oldest buffer segment(s) (${gb(pending.bytes)}) — ${where}`
      );
    } else if (needBytes > 0) {
      this.log.warn("disk critical: no plain buffer footage left to remove");
    }
    this.freedLog = { count: 0, bytes: 0, folders: new Map(), loggedAt: now };
    return freed;
  }

  /** A camera's buffer folder: `buffer/<safeId>` (camera 1) or `buffer/<safeId>~cam2`. */
  courtDir(courtId, camera = 1) {
    return path.join(this.root, cameraDirName(courtId, camera));
  }

  /** Both possible camera folders of a court (clips use whichever has footage). */
  courtDirs(courtId) {
    return [this.courtDir(courtId, 1), this.courtDir(courtId, 2)];
  }

  /** Is any camera of this court recorded by this box? */
  has(courtId) {
    return this.recorders.has(cameraKey(courtId, 1)) || this.recorders.has(cameraKey(courtId, 2));
  }

  /**
   * The cameras of a court this box records, for streams:
   * [{ camera, up, fps, hasAudio }] — `fps`/`hasAudio` undefined until probed.
   */
  cameraInfo(courtId) {
    const out = [];
    for (const camera of [1, 2]) {
      const recorder = this.recorders.get(cameraKey(courtId, camera));
      if (!recorder) continue;
      const info = this.media.current(recorder.dir);
      const fresh = info?.video && info.segmentAtMs >= recorder.createdAt;
      out.push({
        camera,
        up: recorder.state === "ok",
        fps: fresh ? info.video.fps : undefined,
        hasAudio: fresh ? Boolean(info.audio) : undefined,
      });
    }
    return out;
  }

  /** Make the running recorders match `courts` (from GET /config): one per camera. */
  async sync(courts) {
    const wanted = new Map(
      (courts || []).flatMap(courtCameras).map((cam) => [cameraKey(cam.courtId, cam.camera), cam])
    );
    for (const [key, recorder] of this.recorders) {
      const next = wanted.get(key);
      if (!next || next.cameraRtspUrl !== recorder.rtspUrl) {
        this.log.info(
          `${next ? "camera URL changed, restarting" : "camera removed, stopping"} ${recorder.who}`
        );
        this.recorders.delete(key);
        await recorder.stop();
      } else {
        recorder.name = next.name;
        recorder.court = next;
        // Same address re-saved: this recorder already runs with it
        recorder.cameraVersion = next.cameraVersion ?? null;
      }
    }
    for (const [key, cam] of wanted) {
      if (this.recorders.has(key)) continue;
      const recorder = this.newRecorder(cam);
      this.recorders.set(key, recorder);
      recorder.start();
    }
  }

  /**
   * Heartbeat camera entries, one per camera (`camera: 1 | 2`): recorder
   * status, plus `video` / `audio` (audio null = the stream has none) while
   * they describe the last minute.
   */
  statuses() {
    return [...this.recorders.values()].map((r) => {
      const info = this.media.current(r.dir);
      // Only details read from this recorder's own segments (not the previous address's)
      if (!info?.video || info.segmentAtMs < r.createdAt) return r.status();
      return { ...r.status(), video: info.video, audio: info.audio };
    });
  }

  /** Probe each running camera's latest closed segment (cached; ≤ every 30 s per camera). */
  async refreshMedia() {
    for (const recorder of this.recorders.values()) {
      if (!recorder.child) continue;
      await this.media
        .refresh(recorder.dir)
        .catch((err) => this.log.debug(`could not probe ${recorder.who}`, err));
    }
  }

  startTicker(intervalMs = 5000) {
    // CR-053: the disk on its own 5-second timer (was once a minute), so a slow
    // tick (many cameras, probes) never delays it
    const checkDisk = async () => {
      await this.checkDisk().catch((err) => this.log.warn("disk check failed", err));
      this.diskTimer = setTimeout(checkDisk, DISK_CHECK_MS);
    };
    this.diskTimer = setTimeout(checkDisk, 0);
    const run = async () => {
      const now = Date.now();
      for (const recorder of this.recorders.values()) {
        await recorder
          .tick(now, this.keepFor(path.basename(recorder.dir)))
          .catch((err) => this.log.warn(`tick failed for ${recorder.who}`, err));
      }
      await this.pruneOrphans().catch((err) => this.log.warn("prune failed", err));
      await this.refreshMedia();
      this.timer = setTimeout(run, intervalMs);
    };
    this.timer = setTimeout(run, intervalMs);
  }

  /** Folders of cameras that are no longer recorded: let their footage age out, then remove them. */
  async pruneOrphans(now = Date.now()) {
    const active = new Set([...this.recorders.values()].map((r) => path.basename(r.dir)));
    const dirs = await fsp.readdir(this.root).catch(() => []);
    let bytes = 0;
    for (const name of dirs) {
      if (active.has(name)) continue;
      const dir = path.join(this.root, name);
      const entries = await readSegmentEntries(dir);
      const bufferMs = this.settings.bufferSeconds * 1000;
      const pruned = await pruneEntries(dir, entries, now, bufferMs, this.keepFor(name));
      for (const entry of entries) if (!pruned.has(entry.name)) bytes += entry.size || 0;
      const left = await fsp.readdir(dir).catch(() => null);
      if (left && !left.some((f) => f.endsWith(".ts")))
        await fsp.rm(dir, { recursive: true, force: true });
    }
    // CR-053: counted in the heartbeat's bufferMb
    this.orphanBytes = bytes;
  }

  async stopAll() {
    clearTimeout(this.timer);
    clearTimeout(this.diskTimer);
    await Promise.all([...this.recorders.values()].map((r) => r.stop()));
  }

  /** Last resort from process.on("exit"): never leave ffmpeg children behind. */
  killAllSync() {
    for (const recorder of this.recorders.values()) recorder.killSync();
  }
}
