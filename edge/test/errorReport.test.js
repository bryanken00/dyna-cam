import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import { createApi } from "../src/api.js";
import { ErrorReporter, REPORT_WINDOW_MS, reportKind } from "../src/errorReport.js";
import { createLogger, setErrorSink } from "../src/log.js";

/** A reporter with a fake clock and a fake send that records (and can fail). */
function harness({ perHour } = {}) {
  let clock = 1_000_000;
  const sent = [];
  const control = { fail: null };
  const reporter = new ErrorReporter({
    send: async (body) => {
      if (control.fail) throw control.fail;
      sent.push(body);
      return {};
    },
    agentVersion: "9.9.9",
    now: () => clock,
    ...(perHour ? { perHour } : {}),
  });
  const settle = async () => {
    await reporter.pending;
  };
  return {
    reporter,
    sent,
    control,
    settle,
    tick: (ms) => {
      clock += ms;
    },
  };
}

describe("ErrorReporter (CR-055)", () => {
  it("treats the same error with other numbers as one kind", () => {
    assert.equal(
      reportKind("jobs", "could not cut clip 123 after 4 tries"),
      reportKind("jobs", "could not cut clip 987 after 2 tries")
    );
    assert.notEqual(reportKind("jobs", "a"), reportKind("videos", "a"));
  });

  it("sends one report per kind per window, then one with the count", async () => {
    const h = harness();
    for (let i = 0; i < 50; i += 1) {
      h.reporter.report("recorder", `court ${i} camera down`);
      await h.settle();
    }
    assert.equal(h.sent.length, 1);
    assert.deepEqual(h.sent[0], {
      scope: "recorder",
      message: "court 0 camera down",
      count: 1,
      agentVersion: "9.9.9",
    });

    // Another kind goes out at once
    h.reporter.report("videos", "disk critical");
    await h.settle();
    assert.equal(h.sent.length, 2);

    h.tick(REPORT_WINDOW_MS);
    h.reporter.report("recorder", "court 7 camera down");
    await h.settle();
    assert.equal(h.sent.length, 3);
    assert.equal(h.sent[2].count, 50); // 49 held back + this one
  });

  it("masks camera passwords, stream keys and tokens before sending", async () => {
    const h = harness();
    h.reporter.report(
      "recorder",
      "ffmpeg failed for rtsp://admin:S3cret@10.0.0.5:554/stream1 and rtmp://a.rtmp.youtube.com/live2/abcd-efgh-ijkl-mnop token dcb_0123456789abcdefghijklmnop"
    );
    await h.settle();
    const [report] = h.sent;
    assert.ok(!report.message.includes("S3cret"), report.message);
    assert.ok(!report.message.includes("abcd-efgh-ijkl-mnop"), report.message);
    assert.ok(!report.message.includes("dcb_0123456789abcdefghijklmnop"), report.message);
  });

  it("keeps a report it couldn't deliver and pauses while offline; an old API (404) rests an hour", async () => {
    const h = harness();
    h.control.fail = Object.assign(new Error("offline"), { status: 0 });
    h.reporter.report("jobs", "upload rejected");
    await h.settle();
    assert.equal(h.sent.length, 0);

    // Within the minute's pause: held
    h.control.fail = null;
    h.tick(30_000);
    h.reporter.report("jobs", "upload rejected");
    await h.settle();
    assert.equal(h.sent.length, 0);

    // After it: sent, counting every time it happened
    h.tick(31_000);
    h.reporter.report("jobs", "upload rejected");
    await h.settle();
    assert.equal(h.sent.length, 1);
    assert.equal(h.sent[0].count, 3);

    h.control.fail = Object.assign(new Error("API not found"), { status: 404 });
    h.reporter.report("videos", "kept video lost");
    await h.settle();
    h.control.fail = null;
    h.tick(30 * 60_000);
    h.reporter.report("videos", "kept video lost");
    await h.settle();
    assert.equal(h.sent.length, 1, "still resting");
    h.tick(31 * 60_000);
    h.reporter.report("videos", "kept video lost");
    await h.settle();
    assert.equal(h.sent.length, 2);
  });

  it("sends at most its hourly budget across all kinds", async () => {
    const h = harness({ perHour: 3 });
    for (let i = 0; i < 10; i += 1) {
      h.reporter.report("jobs", `different error ${"x".repeat(i)}`);
      await h.settle();
    }
    assert.equal(h.sent.length, 3);
  });

  it("never throws, whatever send does", () => {
    const reporter = new ErrorReporter({
      send: () => {
        throw new Error("sync failure");
      },
    });
    assert.doesNotThrow(() => reporter.report("main", "boom"));
    assert.doesNotThrow(() => reporter.report(undefined, undefined));
  });
});

describe("error lines reach the sink (log.js, CR-055)", () => {
  it("passes error lines (masked) to the sink, and nothing else", () => {
    const seen = [];
    const original = console.error;
    console.error = () => {};
    try {
      setErrorSink((scope, message) => seen.push([scope, message]));
      const log = createLogger("recorder");
      log.warn("a warning");
      log.error("camera rtsp://u:pw123456@10.0.0.9/stream down", new Error("timed out"));
    } finally {
      setErrorSink(null);
      console.error = original;
    }
    assert.equal(seen.length, 1);
    assert.equal(seen[0][0], "recorder");
    assert.ok(!seen[0][1].includes("pw123456"), seen[0][1]);
    assert.match(seen[0][1], /timed out/);
  });
});

describe("api.reportError (CR-055)", () => {
  let server;
  let baseUrl;
  const seen = [];
  before(async () => {
    server = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        seen.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() });
        res.writeHead(202, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, message: "Error reported", data: {} }));
      });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((resolve) => server.close(resolve)));

  it("posts the report with the box's token and User-Agent", async () => {
    const api = createApi({
      apiUrl: baseUrl,
      deviceToken: "dcb_test",
      userAgent: "DynaCamRecorder/test",
    });
    await api.reportError({ scope: "jobs", message: "boom", count: 2, agentVersion: "1.0.0" });
    const [request] = seen;
    assert.equal(request.url, "/api/v1/device/errors");
    assert.equal(request.headers.authorization, "Device dcb_test");
    assert.equal(request.headers["user-agent"], "DynaCamRecorder/test");
    assert.deepEqual(JSON.parse(request.body), {
      scope: "jobs",
      message: "boom",
      count: 2,
      agentVersion: "1.0.0",
    });
  });
});
