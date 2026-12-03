import fsp from "node:fs/promises";
import path from "node:path";
import { isDiskError, noteDiskError, writeJsonAtomic } from "./util.js";

/**
 * Where each buffer segment really sits in wall-clock time.
 *
 * Segments are cut on keyframes, so their length is irregular (1.7–6 s on a
 * Tapo C200), and the `%s` file name is only the second the file was opened —
 * after a connect burst it runs ahead of the content. So the name is not used
 * for timing when anything better exists:
 *
 * - ffmpeg writes `segments.csv` (`name,start,end`) as each segment closes.
 *   The times are CONTENT times (the camera's own timestamps, from 0 at the
 *   start of each ffmpeg run) — smooth, so playback stays smooth.
 * - A segment is closed the moment the next keyframe arrives, so its mtime is
 *   (almost) the wall-clock arrival of content time `end`. `mtime − end` is the
 *   run's anchor plus network delay; the smallest value nearby is the best
 *   estimate of the anchor (delay ≥ 0, connect bursts only add to it).
 * - wall start/end = anchor + content start/end.
 *
 * We do NOT stamp packets with -use_wallclock_as_timestamps: that clumps
 * frames that arrive together (measured: 4 frames within 50 µs), and the
 * clip encoder then drops half of them.
 *
 * The list is truncated on every ffmpeg restart, so rows are merged into
 * `index.json` with the id of the run (`run.json`, written at spawn).
 */

export const SEGMENT_LIST = "segments.csv";
export const SEGMENT_INDEX = "index.json";
/**
 * CR-053: rows added since index.json was last written, one JSON object per
 * line ({ name, run, cStartMs, cEndMs, closedAtMs }). The recorder's tick
 * appends here instead of rewriting the whole index (thousands of rows during
 * a long game) every 5 s, and folds it into index.json now and then.
 */
export const SEGMENT_INDEX_LOG = "index.log";
export const RUN_FILE = "run.json";
const ANCHOR_WINDOW_MS = 120_000;
/** index.log lines, or index rows whose file is gone, before index.json is rewritten. */
export const COMPACT_AFTER = 600;

/** Epoch ms a segment file was opened, from its name; null if it is not a segment. */
export const segmentStartMs = (name) => {
  const match = /^(\d{9,11})\.ts$/.exec(name);
  return match ? Number(match[1]) * 1000 : null;
};

/**
 * Name + mtime + size of every segment file in a folder (missing folder → []).
 * With `cache` (a Map the caller keeps per folder, CR-053) a closed segment is
 * stat'ed once (it never changes again); the newest file is read every time,
 * and names no longer on disk leave the cache.
 */
export async function readSegmentEntries(dir, { cache = null } = {}) {
  let names;
  try {
    names = await fsp.readdir(dir);
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  const segments = names.filter((name) => segmentStartMs(name) !== null);
  // The newest file may still be written: never cached. Any older one was closed
  // before this readdir (a newer file exists), so its stat is final.
  const open = segments.reduce(
    (a, b) => (a === null || segmentStartMs(b) > segmentStartMs(a) ? b : a),
    null
  );
  const entries = await Promise.all(
    segments.map(async (name) => {
      const known = cache?.get(name);
      if (known) return known;
      try {
        const stat = await fsp.stat(path.join(dir, name));
        const entry = { name, path: path.join(dir, name), mtimeMs: stat.mtimeMs, size: stat.size };
        if (name !== open) cache?.set(name, entry);
        return entry;
      } catch (_err) {
        return null; // pruned between readdir and stat
      }
    })
  );
  if (cache) {
    const present = new Set(segments);
    for (const name of cache.keys()) if (!present.has(name)) cache.delete(name);
  }
  return entries.filter(Boolean);
}

/** Footage around a session window is kept this much wider on each side. */
export const SESSION_MARGIN_MS = 10_000;

/**
 * Windows of a court's footage that must outlive the rolling buffer: every
 * session of `courtId` that /config lists (± margin). The API keeps a finished
 * game listed until its game videos are uploaded (CR-006), so there is no
 * time limit here — a session's footage goes when the API stops listing it.
 * → [{ fromMs, toMs }]
 */
export const retentionWindows = (sessions, courtId) =>
  (sessions || [])
    .filter((s) => s.courtId === courtId && Number.isFinite(s.startMs) && Number.isFinite(s.endMs))
    .map((s) => ({ fromMs: s.startMs - SESSION_MARGIN_MS, toMs: s.endMs + SESSION_MARGIN_MS }));

/**
 * Segments that can be deleted: last written before the rolling buffer AND
 * not overlapping any kept session window (a segment spans name → mtime).
 */
export const segmentsToPrune = (entries, nowMs, bufferMs, keep = []) =>
  entries
    .filter((e) => {
      const startMs = segmentStartMs(e.name);
      if (startMs === null || e.mtimeMs >= nowMs - bufferMs) return false;
      return !keep.some((w) => startMs < w.toMs && e.mtimeMs > w.fromMs);
    })
    .map((e) => e.name);

/** ffmpeg's CSV segment list → [{ name, startSec, endSec }]; malformed lines are skipped. */
export function parseSegmentList(text) {
  const rows = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const [name, start, end] = line.split(",").map((part) => part?.trim());
    const startSec = Number(start);
    const endSec = Number(end);
    if (segmentStartMs(name ?? "") === null || start === "" || end === "") continue;
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec < startSec) continue;
    rows.push({ name, startSec, endSec });
  }
  return rows;
}

/**
 * Add list rows to the index as { run, cStartMs, cEndMs, closedAtMs }.
 * `closedAt` is the file's mtime. Returns true if the index changed; the names
 * added are pushed onto `added` when given.
 */
export function mergeSegmentList(index, rows, { run, mtimes, added = null }) {
  let changed = false;
  for (const row of rows) {
    if (index[row.name] || !mtimes.has(row.name)) continue;
    index[row.name] = {
      run,
      cStartMs: Math.round(row.startSec * 1000),
      cEndMs: Math.round(row.endSec * 1000),
      closedAtMs: Math.round(mtimes.get(row.name)),
    };
    added?.push(row.name);
    changed = true;
  }
  return changed;
}

/**
 * Wall-clock anchor for each indexed segment: the smallest `closedAt − cEnd`
 * of its run within ±120 s of content time. CR-053: each run is sorted by
 * content start and swept with a sliding-window minimum (a deque), O(n log n)
 * instead of comparing every pair — 10,800 segments (a 6-hour game) take
 * milliseconds, not a fifth of a second per camera every tick.
 */
export function anchors(index) {
  const byRun = new Map();
  for (const [name, item] of Object.entries(index)) {
    if (!byRun.has(item.run)) byRun.set(item.run, []);
    byRun
      .get(item.run)
      .push({ name, cStartMs: item.cStartMs, offset: item.closedAtMs - item.cEndMs });
  }
  const result = new Map();
  for (const items of byRun.values()) {
    items.sort((a, b) => a.cStartMs - b.cStartMs);
    // Indices inside the window with rising offsets: the front is the minimum
    const deque = new Array(items.length);
    let head = 0;
    let tail = 0;
    let next = 0; // next item to enter the window
    let left = 0; // first item still inside the window
    for (const item of items) {
      while (next < items.length && items[next].cStartMs <= item.cStartMs + ANCHOR_WINDOW_MS) {
        while (tail > head && items[deque[tail - 1]].offset >= items[next].offset) tail -= 1;
        deque[tail] = next;
        tail += 1;
        next += 1;
      }
      while (items[left].cStartMs < item.cStartMs - ANCHOR_WINDOW_MS) left += 1;
      while (deque[head] < left) head += 1;
      result.set(item.name, items[deque[head]].offset);
    }
  }
  return result;
}

/**
 * Time line of the CLOSED segments on disk, oldest first:
 * [{ name, path, startMs, endMs, exact }]. Segments missing from the index
 * (their list row was lost to a hard kill) fall back to name → mtime, except
 * the newest file, which is still being written.
 */
export function buildTimeline(entries, index) {
  const anchorOf = anchors(index);
  const newest = entries.reduce(
    (a, b) => (segmentStartMs(b.name) > segmentStartMs(a?.name ?? "0.ts") ? b : a),
    null
  )?.name;
  const timeline = [];
  for (const entry of entries) {
    const known = index[entry.name];
    if (known) {
      const anchor = anchorOf.get(entry.name);
      timeline.push({
        name: entry.name,
        path: entry.path,
        startMs: anchor + known.cStartMs,
        endMs: anchor + known.cEndMs,
        exact: true,
      });
    } else if (entry.name !== newest) {
      const startMs = segmentStartMs(entry.name);
      timeline.push({
        name: entry.name,
        path: entry.path,
        startMs,
        endMs: Math.max(startMs, entry.mtimeMs),
        exact: false,
      });
    }
  }
  return timeline.sort((a, b) => a.startMs - b.startMs);
}

const isRow = (row) =>
  row !== null &&
  typeof row === "object" &&
  Number.isFinite(row.cStartMs) &&
  Number.isFinite(row.cEndMs) &&
  Number.isFinite(row.closedAtMs);

/**
 * index.json plus the rows appended to index.log since (CR-053), read only —
 * never moved aside or rewritten, so the live view can read it too. A broken
 * index.json reads as empty (the next compaction writes a good one); a log
 * line cut short by a power cut is skipped.
 * → { index, logLines }
 */
export async function readSegmentIndex(dir) {
  const read = (name) => fsp.readFile(path.join(dir, name), "utf8").catch(() => "");
  const [baseText, logText] = await Promise.all([read(SEGMENT_INDEX), read(SEGMENT_INDEX_LOG)]);
  let index = {};
  try {
    const parsed = JSON.parse(baseText || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) index = parsed;
  } catch {
    // broken: rebuilt from the log and segments.csv at the next compaction
  }
  let logLines = 0;
  for (const line of logText.split("\n")) {
    if (!line.trim()) continue;
    logLines += 1;
    try {
      const { name, ...row } = JSON.parse(line);
      if (segmentStartMs(String(name)) !== null && isRow(row)) index[name] = row;
    } catch {
      // cut short by a power cut
    }
  }
  return { index, logLines };
}

const indexLine = (name, { run, cStartMs, cEndMs, closedAtMs }) =>
  `${JSON.stringify({ name, run, cStartMs, cEndMs, closedAtMs })}\n`;

/**
 * Store what changed (the recorder's tick, CR-053): new rows are appended to
 * index.log; once the log or the rows of deleted files reach COMPACT_AFTER,
 * index.json is rewritten (atomically) with the rows of files still on disk
 * and the log emptied. A power cut in between only leaves the same rows in
 * both, read twice.
 */
async function persistIndex(dir, { index, added, logLines, stale }) {
  const logFile = path.join(dir, SEGMENT_INDEX_LOG);
  if (logLines + added.length >= COMPACT_AFTER || stale >= COMPACT_AFTER) {
    await writeJsonAtomic(path.join(dir, SEGMENT_INDEX), index, 0o644);
    await fsp.writeFile(logFile, "", { mode: 0o644 });
    return;
  }
  if (!added.length) return;
  try {
    await fsp.appendFile(logFile, added.map((name) => indexLine(name, index[name])).join(""), {
      mode: 0o644,
    });
  } catch (err) {
    if (isDiskError(err)) noteDiskError(`${err.code} writing the segment index`);
    throw err;
  }
}

/**
 * Read a court folder's segments, list and index → time line. With `persist`
 * (the recorder's tick) new rows are stored (persistIndex); rows of files no
 * longer on disk are left out here and dropped from the files at the next
 * compaction. `entries` (from readSegmentEntries) saves reading the folder twice.
 */
export async function loadTimeline(dir, { persist = false, entries = null } = {}) {
  const { index, logLines } = await readSegmentIndex(dir);
  const { run = "unknown" } = await fsp
    .readFile(path.join(dir, RUN_FILE), "utf8")
    .then((text) => JSON.parse(text) || {})
    .catch(() => ({}));
  const listText = await fsp.readFile(path.join(dir, SEGMENT_LIST), "utf8").catch(() => "");
  const onDisk = entries ?? (await readSegmentEntries(dir));
  const mtimes = new Map(onDisk.map((e) => [e.name, e.mtimeMs]));
  const added = [];
  mergeSegmentList(index, parseSegmentList(listText), { run, mtimes, added });
  let stale = 0;
  for (const name of Object.keys(index)) {
    if (!mtimes.has(name)) {
      delete index[name];
      stale += 1;
    }
  }
  if (persist) await persistIndex(dir, { index, added, logLines, stale });
  return buildTimeline(onDisk, index);
}
