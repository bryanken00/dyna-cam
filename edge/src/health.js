import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { clockCorrection } from "./clock.js";
import { lastDiskWriteError, readJson, writeJsonAtomic } from "./util.js";

/**
 * The box's own health for the heartbeat's `system` field (CR-008): disk,
 * memory, load, uptime, clock offset and the upload backlog. The API turns it
 * into problems ("disk almost full", "clock off", "uploads piling up") and
 * emails staff. CR-053 adds the agent's own uptime, memory and restarts, the
 * running ffmpeg count, the last disk-write error, what the buffer and jobs
 * take on disk, the disk levels and the clock status.
 */

const MB = 1024 * 1024;

/** CR-053: the critical level never goes below the old fixed 500 MB. */
export const DISK_FLOOR_MB = 500;
/** About this much writing at the measured rate must always fit. */
export const DISK_WRITE_SECONDS = 120;

/**
 * The disk levels, in bytes (CR-053):
 * - `criticalBytes`: the larger of `percent` of the disk (DISK_CRITICAL_PERCENT,
 *   default 5) and about 2 minutes of writing at the box's measured rate (never
 *   under 500 MB). Under it the box frees space: kept videos already on Drive,
 *   then the oldest plain buffer by size — never a game's footage.
 * - `emergencyBytes`: the 2 minutes of writing (never under 500 MB) alone.
 *   Under it game footage and kept videos not on Drive go too, oldest first —
 *   recording must never stop.
 * DISK_CRITICAL_MB (`overrideMb`) sets both, as before CR-053.
 */
export function diskLevels({ totalBytes, writeBytesPerSec = 0, percent = 5, overrideMb = null }) {
  if (Number.isFinite(overrideMb)) {
    const bytes = overrideMb * MB;
    return { criticalBytes: bytes, emergencyBytes: bytes };
  }
  const rate = Number.isFinite(writeBytesPerSec) ? Math.max(0, writeBytesPerSec) : 0;
  const emergencyBytes = Math.max(DISK_FLOOR_MB * MB, Math.round(rate * DISK_WRITE_SECONDS));
  const share = Math.round(((Number(totalBytes) || 0) * percent) / 100);
  return { criticalBytes: Math.max(emergencyBytes, share), emergencyBytes };
}

/**
 * Bytes the files under `dir` take (missing folder → 0). Files with more than
 * one link (a job's segments, hard-linked from the buffer) are left out: they
 * take no space of their own.
 */
export async function dirSizeBytes(dir) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let total = 0;
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await dirSizeBytes(full);
    else if (entry.isFile()) {
      const stat = await fsp.lstat(full).catch(() => null);
      if (stat && stat.nlink <= 1) total += stat.size;
    }
  }
  return total;
}

/**
 * How many times the agent restarted: pm2's own count when pm2 passes it
 * (`restart_time` in the environment), else this box's count of starts kept in
 * DATA_DIR/starts.json (the first start is 0). Call once per run.
 */
export async function countRestarts(dataDir, env = process.env) {
  const pm2 = Number(env.restart_time);
  if (String(env.restart_time ?? "").trim() !== "" && Number.isInteger(pm2) && pm2 >= 0) {
    return pm2;
  }
  const file = path.join(dataDir, "starts.json");
  const saved = await readJson(file, {}).catch(() => ({}));
  const starts = (Number.isInteger(saved?.starts) && saved.starts > 0 ? saved.starts : 0) + 1;
  await writeJsonAtomic(file, { starts }).catch(() => {});
  return starts - 1;
}

/**
 * What is still waiting in the job queue: clips not yet uploaded, game videos
 * not yet sent, and the age of the oldest one. Anything else (an old button
 * press) doesn't count.
 *
 * @param {object[]} entries queue.json entries (JobQueue.list())
 * @param {number} now epoch ms
 * @returns {{ pendingClips: number, pendingGames: number, oldestPendingSeconds: number }}
 */
export function queueBacklog(entries, now) {
  let pendingClips = 0;
  let pendingGames = 0;
  let oldest = null;
  for (const entry of entries || []) {
    if (entry?.type === "game") pendingGames += 1;
    else if (entry?.clipId) pendingClips += 1;
    else continue;
    // A game can't be sent before it ends: count from its end, not its start
    const since = Number.isFinite(entry.requestedAtMs) ? entry.requestedAtMs : null;
    if (since !== null && (oldest === null || since < oldest)) oldest = since;
  }
  return {
    pendingClips,
    pendingGames,
    oldestPendingSeconds: oldest === null ? 0 : Math.max(0, Math.round((now - oldest) / 1000)),
  };
}

/**
 * Free and total space of the file system holding `dir`, in MB, or null when
 * it can't be read (the heartbeat goes out without it).
 */
export async function diskSpace(dir, statfs = fsp.statfs) {
  try {
    const stats = await statfs(dir);
    const block = Number(stats.bsize);
    return {
      diskFreeMb: Math.floor((Number(stats.bavail) * block) / MB),
      diskTotalMb: Math.floor((Number(stats.blocks) * block) / MB),
    };
  } catch {
    return null;
  }
}

/**
 * One health sample. Every field is optional on the API side, so a value that
 * can't be read is left out rather than failing the heartbeat.
 *
 * @param {object} opts
 * @param {string} opts.dataDir      DATA_DIR (the buffer lives there)
 * @param {() => object[]} [opts.queueEntries]
 * @param {() => object} [opts.videoStats] CR-040: { localVideos, localVideoMb } kept for Drive
 * @param {number|null} [opts.clockOffsetMs] server − box, from the last /config or heartbeat
 * @param {() => object} [opts.diskReport] CR-053: RecorderManager.diskReport()
 *   { bufferMb, diskCriticalMb, diskCritical, writeKbps }
 * @param {string} [opts.jobsDir]   CR-053: DATA_DIR/jobs, measured for `jobsMb`
 * @param {Promise<number>|number|null} [opts.restarts] CR-053: countRestarts()
 * @param {() => number} [opts.ffmpegCount] CR-053: running ffmpeg/ffprobe processes
 * @param {() => object|null} [opts.diskError] CR-053: { message, atMs } of the last disk-write error
 * @param {() => number} [opts.now]
 * @param {Function} [opts.statfs]
 * @param {typeof os} [opts.osImpl]
 * @param {{ uptime: () => number, memoryUsage: { rss: () => number } }} [opts.processImpl]
 */
export async function sampleHealth({
  dataDir,
  queueEntries = () => [],
  videoStats = null,
  clockOffsetMs = null,
  diskReport = null,
  jobsDir = null,
  restarts = null,
  ffmpegCount = null,
  diskError = lastDiskWriteError,
  now = () => Date.now(),
  statfs = fsp.statfs,
  osImpl = os,
  processImpl = process,
}) {
  const disk = await diskSpace(dataDir, statfs);
  const health = {
    ...(disk ?? {}),
    memFreeMb: Math.floor(osImpl.freemem() / MB),
    memTotalMb: Math.floor(osImpl.totalmem() / MB),
    load1: Math.round(osImpl.loadavg()[0] * 100) / 100,
    cpus: osImpl.cpus().length || 1,
    uptimeSeconds: Math.floor(osImpl.uptime()),
    // CR-053: this agent's own process (pm2 restarts it; the machine's uptime is above)
    agentUptimeSeconds: Math.floor(processImpl.uptime()),
    rssMb: Math.floor(processImpl.memoryUsage.rss() / MB),
    ...queueBacklog(queueEntries(), now()),
    ...(videoStats ? videoStats() : {}),
    ...(diskReport ? diskReport() : {}),
  };
  if (jobsDir) health.jobsMb = Math.floor((await dirSizeBytes(jobsDir)) / MB);
  const restartCount = await Promise.resolve(restarts).catch(() => null);
  if (Number.isInteger(restartCount) && restartCount >= 0) health.restarts = restartCount;
  if (ffmpegCount) health.ffmpegProcesses = ffmpegCount();
  const lastError = diskError?.();
  if (lastError?.message) {
    health.lastDiskError = lastError.message;
    health.lastDiskErrorAt = Math.round(lastError.atMs);
  }
  if (Number.isFinite(clockOffsetMs)) {
    health.clockOffsetMs = Math.round(clockOffsetMs);
    // CR-053: "corrected" (2–30 s, windows moved) or "refused" (> 30 s, no cuts)
    health.clockStatus = clockCorrection(clockOffsetMs).status;
  }
  return health;
}

/**
 * Server clock minus box clock, from a reply's `serverTime` and the request's
 * send/receive times (half the round trip assumed each way). null without a
 * usable serverTime.
 */
export function clockOffset(serverTime, sentAt, receivedAt) {
  if (!Number.isFinite(serverTime)) return null;
  return serverTime - (sentAt + receivedAt) / 2;
}
