import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { makeClip, planClip } from "../src/clipper.js";
import {
  clipOnBoxClock,
  clockCorrection,
  gameOnBoxClock,
  gapsToServerClock,
} from "../src/clock.js";
import { makeGameFile, planGame } from "../src/game.js";

/** CR-053: game and clip windows on a box whose clock is off. */

const R = 1_794_881_000_000; // the moment of the save, server time
const settings = { segmentSeconds: 2, bufferSeconds: 180 };
const silent = { debug() {}, info() {}, warn() {}, error() {} };

/** 2-second segments on the BOX's clock from `fromMs` to `toMs`. */
const timeline = (fromMs, toMs) => {
  const out = [];
  for (let t = fromMs; t < toMs; t += 2000) {
    out.push({
      name: `${t / 1000}.ts`,
      path: `/b/${t / 1000}.ts`,
      startMs: t,
      endMs: t + 2000,
      exact: true,
    });
  }
  return out;
};

describe("clockCorrection", () => {
  it("leaves up to 2 s alone, corrects up to 30 s, refuses beyond", () => {
    assert.deepEqual(clockCorrection(null), { status: "ok", shiftMs: 0 });
    assert.deepEqual(clockCorrection(1999), { status: "ok", shiftMs: 0 });
    assert.deepEqual(clockCorrection(-2000), { status: "ok", shiftMs: 0 });
    assert.deepEqual(clockCorrection(10_000.4), { status: "corrected", shiftMs: 10_000 });
    assert.deepEqual(clockCorrection(-30_000), { status: "corrected", shiftMs: -30_000 });
    const refused = clockCorrection(45_000);
    assert.equal(refused.status, "refused");
    assert.match(refused.reason, /clock is 45\.0s behind the server/);
    assert.ok(refused.reason.length <= 255);
    assert.match(clockCorrection(-31_000).reason, /31\.0s ahead of the server/);
  });

  it("moves windows onto the box's clock and gaps back to the server's", () => {
    assert.equal(clipOnBoxClock({ requestedAtMs: R }, 10_000).requestedAtMs, R - 10_000);
    assert.deepEqual(gameOnBoxClock({ windowStartMs: R, windowEndMs: R + 60_000 }, -5000), {
      windowStartMs: R + 5000,
      windowEndMs: R + 65_000,
    });
    assert.deepEqual(gapsToServerClock([{ startMs: 100, endMs: 200 }], 10_000), [
      { startMs: 10_100, endMs: 10_200 },
    ]);
    const job = { requestedAtMs: R };
    assert.equal(clipOnBoxClock(job, 0), job);
  });
});

describe("a box 10 s behind the server", () => {
  const OFFSET = 10_000; // server − box
  // The box recorded until R + 30 s server time = R + 20 s on its own clock
  const boxTimeline = timeline(R - 200_000, R + 20_000);

  it("cuts the save at the right moment once the window is corrected", () => {
    const job = { clipId: "c1", requestedAtMs: R, preSeconds: 60, postSeconds: 5 };
    const fixed = planClip(clipOnBoxClock(job, OFFSET), [boxTimeline, []], {
      courtKnown: true,
      now: R,
      settings,
    });
    assert.equal(fixed.status, "cut");
    // The save's 60 s before + 5 s after, on the box's clock: R − 70 s → R − 5 s
    assert.equal(fixed.sources[0].segments[0].startMs, R - 70_000);
    assert.equal(fixed.sources[0].segments.at(-1).endMs, R - 4000);
    const wrong = planClip(job, [boxTimeline, []], { courtKnown: true, now: R, settings });
    // Without the correction the clip would start 10 s late
    assert.equal(wrong.sources[0].segments[0].startMs, R - 60_000);
  });

  it("copies the game window that was really played", () => {
    const job = {
      type: "game",
      sessionVideoId: "v1",
      camera: 1,
      windowStartMs: R - 120_000,
      windowEndMs: R,
    };
    const plan = planGame(gameOnBoxClock(job, OFFSET), [boxTimeline, []], {
      courtCameras: [1],
      now: R,
      settings,
    });
    assert.equal(plan.status, "copy");
    assert.equal(plan.segments[0].startMs, R - 130_000);
    assert.equal(plan.segments.at(-1).endMs, R - 10_000);
  });
});

describe("a box more than 30 s off", () => {
  it("refuses to cut a clip or copy a game, with a reason staff can act on", async () => {
    const errors = [];
    const log = { ...silent, error: (line) => errors.push(line) };
    const clip = await makeClip(
      { clipId: "c1", requestedAtMs: R },
      { segmentsDirs: ["/nonexistent"], settings, clockOffsetMs: -45_000, log }
    );
    assert.equal(clip.status, "fail");
    assert.match(clip.reason, /45\.0s ahead of the server/);
    const game = await makeGameFile(
      { type: "game", sessionVideoId: "v1", camera: 1, windowStartMs: R - 1000, windowEndMs: R },
      { segmentsDirs: ["/nonexistent"], settings, clockOffsetMs: 60_000, log }
    );
    assert.equal(game.status, "fail");
    assert.match(game.reason, /60\.0s behind the server.*Retry/);
    assert.equal(errors.length, 2);
  });
});
