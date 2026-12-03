import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { RecorderManager, segmentsToFree } from "../src/recorder.js";

/** CR-053: the disk checked every 5 s, freed from the oldest plain buffer by size. */

const T = 1_794_881_000_000;
const MB = 1024 ** 2;
const GB = 1024 * MB;
const entry = (startSec, size = MB) => ({
  name: `${startSec}.ts`,
  mtimeMs: (startSec + 2) * 1000,
  size,
});

describe("segmentsToFree", () => {
  it("takes the oldest across folders, skipping kept game windows, recent and open files", () => {
    const now = T;
    const base = T / 1000;
    const folders = [
      {
        dir: "/b/court-1",
        entries: [entry(base - 600), entry(base - 598), entry(base - 596), entry(base - 30)],
        // A game kept around the first segment
        keep: [{ fromMs: (base - 610) * 1000, toMs: (base - 599) * 1000 }],
      },
      { dir: "/b/court-2", entries: [entry(base - 597), entry(base - 400), entry(base)] },
    ];
    const chosen = segmentsToFree(folders, 2.5 * MB, { nowMs: now, protectMs: 90_000 });
    assert.deepEqual(
      chosen.map((c) => `${path.basename(c.dir)}/${c.name}`),
      // Oldest by when each was written (mtime), whichever court
      [`court-1/${base - 598}.ts`, `court-2/${base - 597}.ts`, `court-1/${base - 596}.ts`]
    );
    // Never the kept one, the recent one or a folder's newest, whatever is needed
    const all = segmentsToFree(folders, 100 * GB, { nowMs: now, protectMs: 90_000 });
    const names = all.map((c) => c.name);
    assert.ok(!names.includes(`${base - 600}.ts`));
    assert.ok(!names.includes(`${base - 30}.ts`));
    assert.ok(!names.includes(`${base}.ts`));
    assert.equal(all.length, 4);
  });
});

describe("RecorderManager.checkDisk", () => {
  let dir;
  let courtDir;
  const logged = { error: [], warn: [], info: [] };
  const log = {
    debug() {},
    info: (l) => logged.info.push(l),
    warn: (l) => logged.warn.push(l),
    error: (l) => logged.error.push(l),
  };
  const base = T / 1000;

  beforeEach(async () => {
    dir = await fsp.mkdtemp(path.join(os.tmpdir(), "edge-disk-"));
    courtDir = path.join(dir, "buffer", "court-1");
    await fsp.mkdir(courtDir, { recursive: true });
    for (let i = 0; i < 10; i += 1) {
      const file = path.join(courtDir, `${base - 600 + i * 2}.ts`);
      await fsp.writeFile(file, Buffer.alloc(MB));
      const mtime = base - 600 + i * 2 + 2;
      await fsp.utimes(file, mtime, mtime);
    }
    await fsp.writeFile(path.join(courtDir, `${base}.ts`), Buffer.alloc(MB)); // being written
    for (const key of Object.keys(logged)) logged[key] = [];
  });
  afterEach(() => fsp.rm(dir, { recursive: true, force: true }));

  /** A 10 GB disk with `freeMb` free plus whatever the test deletes from the buffer. */
  const manager = (freeMb, settings = {}) => {
    const m = new RecorderManager({
      dataDir: dir,
      settings: {
        bufferSeconds: 180,
        liveDvrSeconds: 60,
        diskWarnGb: 0,
        diskCriticalPercent: 5,
        diskCriticalMb: null,
        ...settings,
      },
      ffmpegMajor: 6,
      log,
    });
    const startBytes = fs.readdirSync(courtDir).length * MB;
    m.statfs = async () => {
      const deleted = startBytes - fs.readdirSync(courtDir).length * MB;
      return { bavail: (freeMb * MB + deleted) / 4096, bsize: 4096, blocks: (10 * GB) / 4096 };
    };
    return m;
  };

  it("under the critical level: cleans kept videos, then frees the oldest plain buffer", async () => {
    // 5% of 10 GB = 512 MB; 509 MB free → 3 MB to free
    const m = manager(509);
    let cleanups = 0;
    m.onDiskCritical = async () => {
      cleanups += 1;
    };
    // A game kept around the two oldest segments
    m.setSessions([
      {
        sessionId: "s1",
        courtId: "court-1",
        startMs: (base - 610) * 1000,
        endMs: (base - 608) * 1000 + 1,
      },
    ]);
    await m.checkDisk(T);
    assert.equal(cleanups, 1);
    const left = fs.readdirSync(courtDir).sort();
    assert.deepEqual(left.slice(0, 2), [`${base - 600}.ts`, `${base - 598}.ts`]); // kept game
    assert.ok(!left.includes(`${base - 596}.ts`));
    assert.ok(!left.includes(`${base - 592}.ts`));
    assert.ok(left.includes(`${base - 590}.ts`));
    assert.equal(left.length, 8);
    assert.equal(m.disk.critical, false); // back above the level
    assert.equal(m.disk.emergency, false);
    assert.match(logged.error.join("\n"), /disk critical: 0\.5 GB free/);
    assert.match(logged.error.join("\n"), /removed the 3 oldest buffer segment/);
    assert.equal(m.keepFor("court-1").length, 1); // game footage still kept
    assert.equal(m.diskReport().diskCriticalMb, 512);
  });

  it("above the critical level: nothing is removed", async () => {
    const m = manager(600);
    m.onDiskCritical = async () => assert.fail("not critical");
    await m.checkDisk(T);
    assert.equal(fs.readdirSync(courtDir).length, 11);
    assert.equal(m.disk.critical, false);
  });

  it("under the emergency level: game footage is no longer kept, so recording goes on", async () => {
    const m = manager(100, { diskCriticalMb: 400 });
    m.setSessions([
      { sessionId: "s1", courtId: "court-1", startMs: (base - 610) * 1000, endMs: T },
    ]);
    await m.checkDisk(T);
    assert.equal(m.disk.critical, true); // no plain buffer outside the game to free
    assert.equal(m.disk.emergency, true);
    assert.deepEqual(m.keepFor("court-1"), []);
    assert.match(logged.error.join("\n"), /game footage is no longer kept/);
    assert.equal(m.diskReport().diskCritical, true);
  });
});
