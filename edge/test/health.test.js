import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { DeviceSync } from "../src/sync.js";
import {
  clockOffset,
  countRestarts,
  diskLevels,
  diskSpace,
  queueBacklog,
  sampleHealth,
} from "../src/health.js";

const MB = 1024 * 1024;
const fakeProcess = { uptime: () => 125.9, memoryUsage: { rss: () => 96.5 * MB } };
const fakeOs = {
  freemem: () => 512 * MB,
  totalmem: () => 4096 * MB,
  loadavg: () => [1.234, 0, 0],
  cpus: () => [{}, {}, {}, {}],
  uptime: () => 3600.7,
};

describe("queueBacklog", () => {
  it("counts clips and games, skips presses, ages from the oldest", () => {
    const now = 1_000_000;
    const backlog = queueBacklog(
      [
        { clipId: "c1", state: "ready", requestedAtMs: now - 30_000 },
        { type: "game", sessionVideoId: "v1", phase: "uploading", requestedAtMs: now - 90_000 },
        { pressId: "p1", state: "press", requestedAtMs: now - 500_000 },
      ],
      now
    );
    assert.deepEqual(backlog, { pendingClips: 1, pendingGames: 1, oldestPendingSeconds: 90 });
  });

  it("is zero for an empty queue", () => {
    assert.deepEqual(queueBacklog([], 5), {
      pendingClips: 0,
      pendingGames: 0,
      oldestPendingSeconds: 0,
    });
  });
});

describe("diskSpace", () => {
  it("reports free (available to us) and total MB", async () => {
    const statfs = async () => ({ bsize: 4096, bavail: 256 * 100, blocks: 256 * 1000 });
    assert.deepEqual(await diskSpace("/x", statfs), { diskFreeMb: 100, diskTotalMb: 1000 });
  });

  it("is null when the folder can't be read", async () => {
    const statfs = async () => {
      throw new Error("ENOENT");
    };
    assert.equal(await diskSpace("/missing", statfs), null);
  });
});

describe("sampleHealth", () => {
  it("collects disk, memory, load, uptime, backlog and the clock offset", async () => {
    const health = await sampleHealth({
      dataDir: "/data",
      queueEntries: () => [{ clipId: "c", state: "waiting", requestedAtMs: 0 }],
      clockOffsetMs: -1234.4,
      now: () => 10_000,
      statfs: async () => ({ bsize: MB, bavail: 20, blocks: 200 }),
      osImpl: fakeOs,
      processImpl: fakeProcess,
      diskError: () => null,
    });
    assert.deepEqual(health, {
      diskFreeMb: 20,
      diskTotalMb: 200,
      memFreeMb: 512,
      memTotalMb: 4096,
      load1: 1.23,
      cpus: 4,
      uptimeSeconds: 3600,
      agentUptimeSeconds: 125,
      rssMb: 96,
      pendingClips: 1,
      pendingGames: 0,
      oldestPendingSeconds: 10,
      clockOffsetMs: -1234,
      clockStatus: "ok",
    });
  });

  it("adds restarts, ffmpeg count, the last disk error, buffer and jobs size (CR-053)", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "edge-health-"));
    try {
      const jobsDir = path.join(dir, "jobs");
      await fs.mkdir(path.join(jobsDir, "v1", "parts"), { recursive: true });
      await fs.writeFile(path.join(jobsDir, "v1", "game.mp4"), Buffer.alloc(3 * MB));
      // A segment hard-linked from the buffer takes no space of its own
      await fs.writeFile(path.join(dir, "seg.ts"), Buffer.alloc(2 * MB));
      await fs.link(path.join(dir, "seg.ts"), path.join(jobsDir, "v1", "parts", "0.ts"));
      const health = await sampleHealth({
        dataDir: dir,
        clockOffsetMs: 45_000,
        diskReport: () => ({
          bufferMb: 812,
          diskCritical: false,
          diskCriticalMb: 3200,
          writeKbps: 900,
        }),
        jobsDir,
        restarts: Promise.resolve(3),
        ffmpegCount: () => 7,
        diskError: () => ({ message: "ENOSPC writing queue.json", atMs: 1234.4 }),
        osImpl: fakeOs,
        processImpl: fakeProcess,
      });
      assert.equal(health.jobsMb, 3);
      assert.equal(health.bufferMb, 812);
      assert.equal(health.diskCriticalMb, 3200);
      assert.equal(health.diskCritical, false);
      assert.equal(health.writeKbps, 900);
      assert.equal(health.restarts, 3);
      assert.equal(health.ffmpegProcesses, 7);
      assert.equal(health.lastDiskError, "ENOSPC writing queue.json");
      assert.equal(health.lastDiskErrorAt, 1234);
      assert.equal(health.clockStatus, "refused");
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("leaves out what it can't read", async () => {
    const health = await sampleHealth({
      dataDir: "/data",
      statfs: async () => {
        throw new Error("nope");
      },
      osImpl: fakeOs,
    });
    assert.equal(health.diskFreeMb, undefined);
    assert.equal(health.clockOffsetMs, undefined);
    assert.equal(health.cpus, 4);
  });
});

describe("diskLevels (CR-053)", () => {
  const GB = 1024 * MB;

  it("is the larger of 5% of the disk and ~2 minutes of writing, never under 500 MB", () => {
    // 256 GB disk, 12 cameras at ~0.5 MB/s: 5% (12.8 GB) wins; emergency = 2 min of writing
    const big = diskLevels({ totalBytes: 256 * GB, writeBytesPerSec: 6 * MB });
    assert.equal(big.criticalBytes, Math.round(256 * GB * 0.05));
    assert.equal(big.emergencyBytes, 6 * MB * 120);
    // A small disk writing fast: the 2 minutes win
    const fast = diskLevels({ totalBytes: 32 * GB, writeBytesPerSec: 20 * MB });
    assert.equal(fast.criticalBytes, 20 * MB * 120);
    // Nothing measured yet on a tiny disk: the old 500 MB floor
    const tiny = diskLevels({ totalBytes: 4 * GB, writeBytesPerSec: 0 });
    assert.deepEqual(tiny, { criticalBytes: 500 * MB, emergencyBytes: 500 * MB });
    assert.equal(diskLevels({ totalBytes: 100 * GB, percent: 10 }).criticalBytes, 10 * GB);
  });

  it("DISK_CRITICAL_MB fixes both levels", () => {
    assert.deepEqual(
      diskLevels({ totalBytes: 256 * GB, writeBytesPerSec: 6 * MB, overrideMb: 800 }),
      {
        criticalBytes: 800 * MB,
        emergencyBytes: 800 * MB,
      }
    );
  });
});

describe("countRestarts (CR-053)", () => {
  it("uses pm2's restart_time when pm2 passes it, else counts starts in DATA_DIR", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "edge-health-"));
    try {
      assert.equal(await countRestarts(dir, { restart_time: "4" }), 4);
      assert.equal(await countRestarts(dir, {}), 0);
      assert.equal(await countRestarts(dir, {}), 1);
      assert.equal(await countRestarts(dir, {}), 2);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("clockOffset", () => {
  it("is server minus the round trip's midpoint", () => {
    assert.equal(clockOffset(5000, 1000, 2000), 3500);
    assert.equal(clockOffset(undefined, 1000, 2000), null);
  });
});

describe("heartbeat system field", () => {
  const makeSync = (api, health) =>
    new DeviceSync({
      api,
      recorders: { statuses: () => [] },
      settings: { dataDir: "/tmp/none" },
      agentVersion: "1.0.0",
      log: { info() {}, warn() {}, error() {}, debug() {} },
      health,
    });

  it("sends system and keeps the offset from the reply", async () => {
    const sent = [];
    const sync = makeSync(
      {
        heartbeat: async (payload) => {
          sent.push(payload);
          return { serverTime: Date.now() + 60_000 };
        },
      },
      async (offset) => ({ diskFreeMb: 1, ...(offset === null ? {} : { clockOffsetMs: offset }) })
    );
    await sync.heartbeat();
    // CR-065: plus whether game videos get the watermark
    assert.deepEqual(sent[0].system, { diskFreeMb: 1, watermark: "off" });
    assert.ok(sync.clockOffsetMs > 55_000 && sync.clockOffsetMs < 65_000);
    await sync.heartbeat();
    assert.ok(sent[1].system.clockOffsetMs > 55_000);
  });

  it("still sends the heartbeat when the sample fails, and omits system without a sampler", async () => {
    const sent = [];
    const api = { heartbeat: async (payload) => sent.push(payload) };
    await makeSync(api, async () => {
      throw new Error("boom");
    }).heartbeat();
    await makeSync(api, null).heartbeat();
    assert.equal(sent.length, 2);
    assert.equal("system" in sent[0], false);
    assert.equal("system" in sent[1], false);
  });
});
