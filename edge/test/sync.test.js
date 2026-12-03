import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { DeviceSync } from "../src/sync.js";

const silent = { debug() {}, info() {}, warn() {}, error() {} };

describe("DeviceSync timers (BUG-040)", () => {
  it("keeps one timer per loop however many times the loops run", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      const sync = new DeviceSync({
        api: {},
        recorders: {},
        settings: { dataDir: "/tmp/unused", heartbeatSeconds: 30, configRefreshSeconds: 60 },
        agentVersion: "test",
        log: silent,
      });
      let beats = 0;
      let refreshes = 0;
      sync.heartbeat = async () => {
        beats += 1;
      };
      sync.refresh = async () => {
        refreshes += 1;
      };
      sync.startTimers();
      assert.equal(sync.timers.size, 2);
      for (let i = 0; i < 200; i += 1) {
        mock.timers.tick(30_000);
        // let each run's awaited fn() settle and schedule its next timer
        await new Promise((resolve) => setImmediate(resolve));
      }
      assert.ok(beats >= 190, `heartbeat ran ${beats} times`);
      assert.ok(refreshes >= 90, `config refresh ran ${refreshes} times`);
      assert.equal(sync.timers.size, 2, "one handle per loop, not one per run");
      sync.stop();
      const before = beats;
      mock.timers.tick(120_000);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(beats, before, "stop() clears the pending timers");
    } finally {
      mock.timers.reset();
    }
  });
});
