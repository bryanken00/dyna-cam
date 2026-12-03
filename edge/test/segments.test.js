import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { performance } from "node:perf_hooks";
import {
  anchors,
  buildTimeline,
  COMPACT_AFTER,
  loadTimeline,
  mergeSegmentList,
  parseSegmentList,
  readSegmentEntries,
  readSegmentIndex,
  retentionWindows,
  SEGMENT_INDEX_LOG,
  segmentStartMs,
  segmentsToPrune,
} from "../src/segments.js";

const T0 = 1_794_881_000_000;

describe("segment names", () => {
  it("parses <epoch>.ts and nothing else", () => {
    assert.equal(segmentStartMs("1794881180.ts"), 1794881180000);
    assert.equal(segmentStartMs("segments.csv"), null);
    assert.equal(segmentStartMs("abc.ts"), null);
    assert.equal(segmentStartMs("1794881180.ts.tmp"), null);
  });
});

describe("parseSegmentList", () => {
  it("reads ffmpeg's CSV list (content seconds) and skips half-written or bad rows", () => {
    const text = [
      "1794881000.ts,0.000000,2.100000",
      "1794881002.ts,2.100000,4.150000",
      "garbage",
      "1794881004.ts,4.15,",
      "1794881009.ts,9,8",
      "",
    ].join("\n");
    assert.deepEqual(parseSegmentList(text), [
      { name: "1794881000.ts", startSec: 0, endSec: 2.1 },
      { name: "1794881002.ts", startSec: 2.1, endSec: 4.15 },
    ]);
  });
});

describe("mergeSegmentList + anchors", () => {
  it("records each closed segment with its run and close time, once", () => {
    const index = {};
    const rows = parseSegmentList(
      "1794881000.ts,0,2.1\n1794881002.ts,2.1,4.15\n1794881099.ts,9,10\n"
    );
    const mtimes = new Map([
      ["1794881000.ts", T0 + 2180],
      ["1794881002.ts", T0 + 4200],
    ]);
    assert.equal(mergeSegmentList(index, rows, { run: "r1", mtimes }), true);
    assert.deepEqual(index["1794881000.ts"], {
      run: "r1",
      cStartMs: 0,
      cEndMs: 2100,
      closedAtMs: T0 + 2180,
    });
    assert.equal(index["1794881099.ts"], undefined, "not on disk");
    assert.equal(mergeSegmentList(index, rows, { run: "r2", mtimes }), false);
    assert.equal(index["1794881000.ts"].run, "r1");
  });

  it("anchors each run on its smallest close delay, ignoring a connect burst", () => {
    // Run starts at T0. Close delays: 900 ms (burst), then 60, 40, 55 ms.
    const index = {
      "a.ts": { run: "r1", cStartMs: 0, cEndMs: 2100, closedAtMs: T0 + 2100 + 900 },
      "b.ts": { run: "r1", cStartMs: 2100, cEndMs: 4150, closedAtMs: T0 + 4150 + 60 },
      "c.ts": { run: "r1", cStartMs: 4150, cEndMs: 10_250, closedAtMs: T0 + 10_250 + 40 },
      "d.ts": { run: "r1", cStartMs: 10_250, cEndMs: 12_450, closedAtMs: T0 + 12_450 + 55 },
      // another ffmpeg run, 30 s later, content restarting at 0
      "e.ts": { run: "r2", cStartMs: 0, cEndMs: 2000, closedAtMs: T0 + 42_000 + 70 },
    };
    const result = anchors(index);
    assert.equal(result.get("a.ts"), T0 + 40);
    assert.equal(result.get("d.ts"), T0 + 40);
    assert.equal(result.get("e.ts"), T0 + 40_070);
  });
});

describe("buildTimeline", () => {
  it("maps content time to wall clock with irregular lengths, and falls back to name → mtime", () => {
    const lengths = [2.1, 2.05, 2.1, 6.1, 2.2];
    const index = {};
    const entries = [];
    let c = 0;
    lengths.forEach((len, i) => {
      const name = `${1794881000 + i * 3}.ts`;
      const cEnd = c + len * 1000;
      index[name] = { run: "r1", cStartMs: c, cEndMs: cEnd, closedAtMs: T0 + cEnd + 50 };
      entries.push({ name, path: `/b/${name}`, mtimeMs: T0 + cEnd + 50 });
      c = cEnd;
    });
    // not in the index: an old segment and the one being written
    entries.push({ name: "1794880990.ts", path: "/b/1794880990.ts", mtimeMs: T0 - 8000 });
    entries.push({ name: "1794881020.ts", path: "/b/1794881020.ts", mtimeMs: T0 + 20_000 });

    const timeline = buildTimeline(entries, index);
    assert.deepEqual(
      timeline.map((s) => [s.name, s.startMs - T0, s.endMs - T0, s.exact]),
      [
        ["1794880990.ts", -10_000, -8000, false],
        ["1794881000.ts", 50, 2150, true],
        ["1794881003.ts", 2150, 4200, true],
        ["1794881006.ts", 4200, 6300, true],
        ["1794881009.ts", 6300, 12_400, true],
        ["1794881012.ts", 12_400, 14_600, true],
      ]
    );
  });
});

describe("segmentsToPrune", () => {
  it("deletes only segments last written before the buffer", () => {
    const now = 1_800_000_000_000;
    const entries = [
      { name: "1799999700.ts", mtimeMs: now - 200_000 },
      { name: "1799999900.ts", mtimeMs: now - 100_000 },
      { name: "index.json", mtimeMs: now - 999_000 },
    ];
    assert.deepEqual(segmentsToPrune(entries, now, 180_000), ["1799999700.ts"]);
  });
});

describe("loadTimeline", () => {
  it("merges segments.csv into index.json under the current run and forgets deleted files", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "edge-seg-"));
    try {
      const touch = async (name, mtimeMs) => {
        await fs.writeFile(path.join(dir, name), "x");
        await fs.utimes(path.join(dir, name), mtimeMs / 1000, mtimeMs / 1000);
      };
      await touch("1794881000.ts", T0 + 2140);
      await touch("1794881002.ts", T0 + 4190);
      await touch("1794881004.ts", T0 + 5000); // being written
      await fs.writeFile(path.join(dir, "run.json"), JSON.stringify({ run: "run-1" }));
      await fs.writeFile(
        path.join(dir, "index.json"),
        JSON.stringify({ "1794880000.ts": { run: "old", cStartMs: 0, cEndMs: 1, closedAtMs: 1 } })
      );
      await fs.writeFile(
        path.join(dir, "segments.csv"),
        "1794881000.ts,0.000000,2.100000\n1794881002.ts,2.100000,4.150000\n"
      );

      const timeline = await loadTimeline(dir, { persist: true });
      assert.deepEqual(
        timeline.map((s) => [s.name, s.startMs - T0, s.endMs - T0, s.exact]),
        [
          ["1794881000.ts", 40, 2140, true],
          ["1794881002.ts", 2140, 4190, true],
        ]
      );
      // CR-053: new rows are appended to index.log; index.json is left as it was
      const log = await fs.readFile(path.join(dir, SEGMENT_INDEX_LOG), "utf8");
      assert.equal(log.trim().split("\n").length, 2);
      const base = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
      assert.deepEqual(Object.keys(base), ["1794880000.ts"]);
      const { index } = await readSegmentIndex(dir);
      assert.equal(index["1794881000.ts"].run, "run-1");
      assert.equal(index["1794881002.ts"].cEndMs, 4150);

      // Read again: nothing new, nothing appended
      await loadTimeline(dir, { persist: true });
      const again = await fs.readFile(path.join(dir, SEGMENT_INDEX_LOG), "utf8");
      assert.equal(again, log);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("folds the log into index.json and forgets deleted files once it is long (CR-053)", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "edge-seg-"));
    try {
      const count = COMPACT_AFTER + 5;
      const rows = [];
      for (let i = 0; i < count; i += 1) {
        const name = `${1794881000 + i * 2}.ts`;
        await fs.writeFile(path.join(dir, name), "x");
        const mtime = (T0 + i * 2000 + 2100) / 1000;
        await fs.utimes(path.join(dir, name), mtime, mtime);
        rows.push(`${name},${(i * 2).toFixed(6)},${(i * 2 + 2).toFixed(6)}`);
      }
      await fs.writeFile(path.join(dir, "run.json"), JSON.stringify({ run: "run-1" }));
      await fs.writeFile(
        path.join(dir, "index.json"),
        JSON.stringify({ "1794880000.ts": { run: "old", cStartMs: 0, cEndMs: 1, closedAtMs: 1 } })
      );
      await fs.writeFile(path.join(dir, "segments.csv"), `${rows.join("\n")}\n`);
      await fs.writeFile(path.join(dir, SEGMENT_INDEX_LOG), "{broken line\n");

      const timeline = await loadTimeline(dir, { persist: true });
      assert.equal(timeline.length, count); // every file has its list row
      assert.equal(await fs.readFile(path.join(dir, SEGMENT_INDEX_LOG), "utf8"), "");
      const base = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
      assert.equal(Object.keys(base).length, count);
      assert.equal(base["1794880000.ts"], undefined);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("readSegmentEntries cache (CR-053)", () => {
  it("stats a closed segment once, the newest file every time", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "edge-seg-"));
    try {
      await fs.writeFile(path.join(dir, "1794881000.ts"), "aa");
      await fs.writeFile(path.join(dir, "1794881002.ts"), "b");
      const cache = new Map();
      await readSegmentEntries(dir, { cache });
      assert.deepEqual([...cache.keys()], ["1794881000.ts"]); // the newest isn't cached
      await fs.writeFile(path.join(dir, "1794881002.ts"), "bbbb"); // still growing
      await fs.rm(path.join(dir, "1794881000.ts"));
      const entries = await readSegmentEntries(dir, { cache });
      assert.deepEqual(
        entries.map((e) => [e.name, e.size]),
        [["1794881002.ts", 4]]
      );
      assert.equal(cache.size, 0); // gone from disk → gone from the cache
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("timing benchmark (CR-053)", () => {
  // A 6-hour game at 2-second segments, in two recorder runs
  const COUNT = 10_800;
  const index = {};
  const entries = [];
  for (let i = 0; i < COUNT; i += 1) {
    const name = `${1794881000 + i * 2}.ts`;
    const run = i < COUNT / 2 ? "run-1" : "run-2";
    const cStartMs = (i % (COUNT / 2)) * 2000;
    // Network delay jitter: 0–300 ms
    const closedAtMs = T0 + i * 2000 + 2000 + ((i * 37) % 300);
    index[name] = { run, cStartMs, cEndMs: cStartMs + 2000, closedAtMs };
    entries.push({ name, path: `/b/${name}`, mtimeMs: closedAtMs });
  }

  it("anchors 10,800 segments the same as comparing every pair", () => {
    const fast = anchors(index);
    // The old O(n²) rule on a sample: the smallest offset of the run within ±120 s
    for (const i of [0, 1, 59, 60, 61, 5399, 5400, 5401, 7777, COUNT - 1]) {
      const name = `${1794881000 + i * 2}.ts`;
      const item = index[name];
      let best = Infinity;
      for (const other of Object.values(index)) {
        if (other.run === item.run && Math.abs(other.cStartMs - item.cStartMs) <= 120_000) {
          best = Math.min(best, other.closedAtMs - other.cEndMs);
        }
      }
      assert.equal(fast.get(name), best, name);
    }
  });

  it("builds the time line of 10,800 segments in a few milliseconds", () => {
    buildTimeline(entries, index); // warm up
    const runs = 5;
    const started = performance.now();
    for (let i = 0; i < runs; i += 1) buildTimeline(entries, index);
    const ms = (performance.now() - started) / runs;
    // Was ~200 ms per camera with the pairwise anchors; a generous bound for slow machines
    assert.ok(ms < 50, `buildTimeline took ${ms.toFixed(1)} ms`);
    console.log(`# buildTimeline(10,800 segments): ${ms.toFixed(2)} ms`);
  });
});

describe("session retention", () => {
  const now = 1_800_000_000_000;
  const sessions = [
    { sessionId: "s1", courtId: "court-1", startMs: now - 3_600_000, endMs: now - 600_000 }, // ended 10 min ago
    { sessionId: "s2", courtId: "court-1", startMs: now - 9_000_000, endMs: now - 7_200_000 }, // ended 2 h ago
    { sessionId: "s3", courtId: "court-2", startMs: now - 3_600_000, endMs: now },
  ];

  it("keeps every listed session of the court, ±10 s, with no time limit after it ends", () => {
    assert.deepEqual(retentionWindows(sessions, "court-1"), [
      { fromMs: now - 3_600_000 - 10_000, toMs: now - 600_000 + 10_000 },
      { fromMs: now - 9_000_000 - 10_000, toMs: now - 7_200_000 + 10_000 },
    ]);
    // CR-006: no "end + 30 min" cut-off — a game ended 2 h ago (not uploaded yet) is still kept
    assert.equal(retentionWindows(sessions, "court-1", now + 24 * 3_600_000).length, 2);
    assert.deepEqual(retentionWindows(undefined, "court-1"), []);
    // Kept only while the API lists it: gone from /config → nothing kept
    assert.deepEqual(retentionWindows(sessions.slice(2), "court-1"), []);
  });

  it("keeps segments overlapping a session window and still prunes the others", () => {
    const keep = retentionWindows(sessions.slice(0, 1), "court-1");
    const seg = (startMs, lenMs = 2000) => ({
      name: `${Math.floor(startMs / 1000)}.ts`,
      mtimeMs: startMs + lenMs,
    });
    const entries = [
      seg(now - 4_000_000), // before the session → pruned
      seg(now - 3_600_000 - 9000), // inside the 10 s margin before the start → kept
      seg(now - 2_000_000), // during the session → kept
      seg(now - 600_000 + 5000), // just after the end, inside the margin → kept
      seg(now - 500_000), // after the session → pruned
      seg(now - 60_000), // inside the rolling buffer → kept
    ];
    assert.deepEqual(segmentsToPrune(entries, now, 180_000, keep), [
      entries[0].name,
      entries[4].name,
    ]);
    // without sessions everything older than the buffer goes
    assert.equal(segmentsToPrune(entries, now, 180_000).length, 5);
  });
});
