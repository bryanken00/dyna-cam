// CR-055 — background jobs run once at a time across API processes (GET_LOCK), keep
// their last run in job_runs, and /health turns degraded when a job stops; every
// line logged during a request carries its request ID and the caller's company.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { Writable } from "node:stream";
import winston from "winston";

import { startTestApp } from "./helpers/testApp.js";

const FORMAT = "YYYY-MM-DD HH:mm:ss";

/** Resolves when `resolve()` is called — to hold a job run open. */
const gate = () => {
  let open;
  const promise = new Promise((resolve) => {
    open = resolve;
  });
  return { promise, open };
};

describe("background jobs and logs (CR-055)", () => {
  let ctx;
  let jobs;
  let moment;
  let otherProcessDb;

  const jobRow = async (name) =>
    (await ctx.sql.query(`SELECT * FROM job_runs WHERE jobName = ?`, [name]))[0][0];

  before(async () => {
    ctx = await startTestApp();
    jobs = await ctx.importFromBack("server/src/utils/jobRunner.js");
    ({ moment } = await ctx.importFromBack("server/src/utils/dateUtils.js"));
    // A second API process: its own pool on the same database
    const { default: Database } = await ctx.importFromBack("server/config/database.js");
    otherProcessDb = new Database();
    await otherProcessDb.initialize();
  });
  after(async () => {
    await otherProcessDb?.close().catch(() => {});
    await ctx?.stop();
  });

  it("two runners on one job: only one runs, the other skips; the next run goes ahead", async () => {
    const hold = gate();
    let runs = 0;
    const job = {
      name: "lockTest",
      intervalMs: 60_000,
      alert: () => {},
      run: async () => {
        runs += 1;
        await hold.promise;
        return "done";
      },
    };
    const first = jobs.runJobOnce(ctx.db, job);
    // Let the first one take the lock
    for (let i = 0; i < 50 && runs === 0; i += 1) await new Promise((r) => setTimeout(r, 20));
    assert.equal(runs, 1);

    const second = await jobs.runJobOnce(otherProcessDb, job);
    assert.deepEqual(second, { status: "locked" });
    const sameProcess = await jobs.runJobOnce(ctx.db, job);
    assert.deepEqual(sameProcess, { status: "locked" });

    hold.open();
    assert.deepEqual(await first, { status: "ran", result: "done" });
    assert.equal(runs, 1);

    // Released: the other process runs it next time
    const next = await jobs.runJobOnce(otherProcessDb, {
      ...job,
      run: () => Promise.resolve("again"),
    });
    assert.deepEqual(next, { status: "ran", result: "again" });

    const row = await jobRow("lockTest");
    assert.ok(row.lastStartAt);
    assert.ok(row.lastSuccessAt);
    assert.equal(row.intervalSeconds, 60);
    assert.equal(row.lastError, null);
  });

  it("a failed run is recorded and alerted, never thrown", async () => {
    const alerted = [];
    const result = await jobs.runJobOnce(ctx.db, {
      name: "failTest",
      intervalMs: 30_000,
      alert: (name, err) => alerted.push([name, err.message]),
      run: () => Promise.reject(new Error("database went away")),
    });
    assert.equal(result.status, "failed");
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(alerted, [["failTest", "database went away"]]);
    const row = await jobRow("failTest");
    assert.equal(row.lastError, "database went away");
    assert.ok(row.lastErrorAt);
    assert.equal(row.lastSuccessAt, null);
  });

  it("a scheduled job never overlaps its own slow run", async () => {
    const hold = gate();
    let runs = 0;
    const stop = jobs.scheduleJob(ctx.db, {
      name: "overlapTest",
      intervalMs: 20,
      run: async () => {
        runs += 1;
        await hold.promise;
      },
    });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(runs, 1); // ten ticks, one run still going
    hold.open();
    await new Promise((r) => setTimeout(r, 100));
    stop();
    assert.ok(runs >= 2);
  });

  it("a scheduled job runs once per interval across processes, not once per process", async () => {
    // A 60 s job skips when any process started it in the last 55 s; 10 min → 9 min 55 s
    assert.equal(jobs.scheduledGapMs(60_000), 55_000);
    assert.equal(jobs.scheduledGapMs(30_000), 27_000);
    assert.equal(jobs.scheduledGapMs(600_000), 595_000);
    assert.equal(jobs.scheduledGapMs(20), 0);

    let runs = 0;
    const job = {
      name: "onceTest",
      intervalMs: 60_000,
      minGapMs: jobs.scheduledGapMs(60_000),
      alert: () => {},
      run: () => {
        runs += 1;
        return Promise.resolve();
      },
    };
    assert.equal((await jobs.runJobOnce(ctx.db, job)).status, "ran");
    // The other process's timer ticks a few seconds later in the same minute: it skips
    assert.deepEqual(await jobs.runJobOnce(otherProcessDb, job), { status: "recent" });
    assert.equal(runs, 1);

    // A minute on (or the first process stopped): whoever ticks next runs it
    const minuteAgo = moment().tz("Asia/Manila").subtract(60, "seconds").format(FORMAT);
    await ctx.sql.query(`UPDATE job_runs SET lastStartAt = ? WHERE jobName = 'onceTest'`, [
      minuteAgo,
    ]);
    assert.equal((await jobs.runJobOnce(otherProcessDb, job)).status, "ran");
    assert.equal(runs, 2);
  });

  it("a body the API can't read is the client's error (4xx), never a 5xx", async () => {
    const owner = await ctx.owner();
    const badJson = await ctx.get("/api/v1/admin/venues", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${owner.token}` },
      body: "{bad json",
    });
    assert.equal(badJson.status, 400);

    const tooLarge = await ctx.get("/api/v1/admin/venues", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({ name: "x".repeat(3 * 1024 * 1024) }),
    });
    assert.equal(tooLarge.status, 413);

    // A multipart upload cut off before its closing boundary
    const cutOff = await ctx.get("/api/v1/upload/image", {
      method: "POST",
      headers: {
        "Content-Type": "multipart/form-data; boundary=XyZ",
        Authorization: `Bearer ${owner.token}`,
      },
      body: '--XyZ\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\nabc',
    });
    assert.equal(cutOff.status, 400);
  });

  it("/health reports a stale job as degraded (503), and ok again once it runs", async () => {
    const ago = (minutes) => moment().tz("Asia/Manila").subtract(minutes, "minutes").format(FORMAT);
    await ctx.sql.query(
      `INSERT INTO job_runs (jobName, intervalSeconds, lastStartAt, lastSuccessAt, dateCreated, dateUpdated)
       VALUES ('staleTest', 60, ?, ?, ?, ?)`,
      [ago(10), ago(10), ago(60), ago(60)]
    );

    // Not scheduled in this process: not on /health
    let res = await ctx.get("/health");
    let body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.jobs.staleTest, undefined);

    // Scheduled here 10 minutes ago (a job just started gets its 5 intervals of grace)
    jobs.registerJob("staleTest", 60_000, -10 * 60_000);
    try {
      res = await ctx.get("/health");
      body = await res.json();
      assert.equal(res.status, 503);
      assert.equal(body.status, "degraded");
      assert.equal(body.checks.jobs, "down");
      assert.equal(body.jobs.staleTest.ok, false);
      assert.match(body.jobs.staleTest.lastSuccessAt, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);

      // 4 minutes ago is within 5 × 1 minute
      await ctx.sql.query(`UPDATE job_runs SET lastSuccessAt = ? WHERE jobName = 'staleTest'`, [
        ago(4),
      ]);
      res = await ctx.get("/health");
      body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.status, "ok");
      assert.equal(body.jobs.staleTest.ok, true);

      // A job that never succeeded is fine just after it starts, not 5 intervals later
      jobs.registerJob("neverRan", 60_000);
      res = await ctx.get("/health");
      assert.equal(res.status, 200);
      jobs.registerJob("neverRan", 60_000, -6 * 60_000);
      res = await ctx.get("/health");
      body = await res.json();
      assert.equal(res.status, 503);
      assert.deepEqual(body.jobs.neverRan, { lastSuccessAt: null, ok: false });
      jobs.unregisterJob("neverRan");

      // Just restarted (a deploy): an old success doesn't fail /health before the first run
      await ctx.sql.query(`UPDATE job_runs SET lastSuccessAt = ? WHERE jobName = 'staleTest'`, [
        ago(60),
      ]);
      jobs.registerJob("staleTest", 60_000);
      res = await ctx.get("/health");
      assert.equal(res.status, 200);
    } finally {
      jobs.unregisterJob("staleTest");
      jobs.unregisterJob("neverRan");
    }
  });

  it("every line logged during a request carries its request ID and the caller's company", async () => {
    const { logger } = await ctx.importFromBack("server/config/logger.js");
    const lines = [];
    const capture = new winston.transports.Stream({
      stream: new Writable({
        objectMode: true,
        write(info, _encoding, callback) {
          lines.push({ ...info });
          callback();
        },
      }),
    });
    logger.add(capture);
    try {
      const staff = await ctx.createStaff("Logs", { access: "read" });
      const [[{ companyId }]] = await ctx.sql.query(
        `SELECT companyId FROM users WHERE accountId = ?`,
        [staff.accountId]
      );
      const requestId = "trace-0123456789";
      // A password change with nothing in it: refused after sign-in, with a line logged on
      // the way (the CSRF check's) as well as the access line at the end
      const res = await ctx.api("PUT", "/admin/auth/me/password", {
        token: staff.token,
        headers: { "X-Request-Id": requestId },
        body: {},
      });
      assert.equal(res.status, 400);
      await new Promise((r) => setTimeout(r, 50)); // the access line is written on finish

      const mine = lines.filter((line) => line.requestId === requestId);
      assert.ok(mine.length >= 2, JSON.stringify(lines));
      for (const line of mine) {
        assert.equal(line.companyId, companyId, JSON.stringify(line));
        assert.equal(line.accountId, staff.accountId, JSON.stringify(line));
      }
      const access = mine.find((line) => line.type === "access");
      assert.ok(access, "an access-log line");
      assert.equal(access.status, 400);
      assert.equal(access.url, "/api/v1/admin/auth/me/password");
      assert.equal(access.method, "PUT");

      // A client's request ID that isn't ID-shaped is replaced, never logged as sent
      const odd = await ctx.api("GET", "/admin/venues", {
        token: staff.token,
        headers: { "X-Request-Id": 'bad id "x" {injected}' },
      });
      assert.equal(odd.status, 200);
      assert.ok(!lines.some((line) => String(line.requestId).includes("injected")));
    } finally {
      logger.remove(capture);
    }
  });
});
