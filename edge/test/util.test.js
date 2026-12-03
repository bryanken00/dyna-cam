import assert from "node:assert/strict";
import { describe, it } from "node:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseRetryAfter } from "../src/api.js";
import {
  backoffMs,
  clearDiskError,
  expBackoffMs,
  lastDiskWriteError,
  maskCredentials,
  noteDiskError,
  registerUrlPassword,
  safeId,
  truncate,
  writeJsonAtomic,
} from "../src/util.js";

describe("maskCredentials", () => {
  it("hides the password of an RTSP URL but keeps the user and host", () => {
    assert.equal(
      maskCredentials("rtsp://camuser:s3cret@192.168.1.50:554/stream1"),
      "rtsp://camuser:***@192.168.1.50:554/stream1"
    );
  });

  it("covers passwords with a raw @ and URLs inside ffmpeg messages", () => {
    const line =
      "Error opening input file rtsp://admin:p@ss:w0rd@10.0.0.9/stream1. Connection refused";
    const masked = maskCredentials(line);
    assert.equal(
      masked,
      "Error opening input file rtsp://admin:***@10.0.0.9/stream1. Connection refused"
    );
    assert.doesNotMatch(masked, /w0rd|p@ss/);
  });

  it("hides a Google Drive upload session's upload_id (CR-040)", () => {
    assert.equal(
      maskCredentials(
        "PUT https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=ABpAL-xyz_123 failed"
      ),
      "PUT https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=**** failed"
    );
  });

  it("BUG-040: covers a camera password with a slash, and one with a space once registered", () => {
    assert.equal(
      maskCredentials("rtsp://admin:pa/ss@10.0.0.9:554/stream1 timed out"),
      "rtsp://admin:***@10.0.0.9:554/stream1 timed out"
    );
    assert.doesNotMatch(maskCredentials("rtsp://admin:a/b/c@cam/x"), /a\/b\/c/);
    // A space splits the URL in a log line: the registered password is still hidden
    registerUrlPassword("rtsp://admin:my pass99@10.0.0.7/stream2");
    const line = maskCredentials("Error opening rtsp://admin:my pass99@10.0.0.7/stream2");
    assert.doesNotMatch(line, /my pass99|pass99/);
    // Other URLs still stop at the first "/"
    assert.equal(
      maskCredentials("GET https://api.example/x?email=a@b.com"),
      "GET https://api.example/x?email=a@b.com"
    );
  });

  it("masks a user-only userinfo and leaves plain URLs alone", () => {
    assert.equal(maskCredentials("rtsp://token@cam/x"), "rtsp://***@cam/x");
    assert.equal(maskCredentials("rtsp://10.0.0.9/stream1"), "rtsp://10.0.0.9/stream1");
    assert.equal(maskCredentials(null), null);
  });
});

describe("helpers", () => {
  it("safeId keeps business IDs and hashes anything else", () => {
    assert.equal(safeId("4b0c-uuid-1"), "4b0c-uuid-1");
    assert.match(safeId("../../etc"), /^id-[0-9a-f]{16}$/);
  });

  it("expBackoffMs doubles and caps", () => {
    assert.deepEqual(
      [1, 2, 3, 4, 5, 6].map((n) => expBackoffMs(n, 2000, 30_000)),
      [2000, 4000, 8000, 16_000, 30_000, 30_000]
    );
  });

  it("backoffMs is full jitter: anywhere from 0 to the capped delay (CR-053)", () => {
    assert.deepEqual(
      [1, 2, 3, 4, 5, 6].map((n) => backoffMs(n, 2000, 30_000, () => 1)),
      [2000, 4000, 8000, 16_000, 30_000, 30_000]
    );
    assert.equal(
      backoffMs(5, 2000, 30_000, () => 0),
      0
    );
    assert.equal(
      backoffMs(5, 2000, 30_000, () => 0.5),
      15_000
    );
    // A fleet retrying after the same outage spreads out instead of retrying in step
    const delays = Array.from({ length: 200 }, () => backoffMs(10, 2000, 60_000));
    assert.ok(delays.every((d) => d >= 0 && d <= 60_000));
    assert.ok(new Set(delays).size > 150);
    assert.ok(Math.min(...delays) < 15_000 && Math.max(...delays) > 45_000);
  });

  it("parseRetryAfter reads seconds and HTTP dates (CR-053)", () => {
    const now = Date.parse("2026-12-03T10:00:00Z");
    assert.equal(parseRetryAfter("120", now), 120_000);
    assert.equal(parseRetryAfter("Thu, 03 Dec 2026 10:00:30 GMT", now), 30_000);
    assert.equal(parseRetryAfter("Thu, 03 Dec 2026 09:00:00 GMT", now), 0);
    assert.equal(parseRetryAfter("soon", now), null);
    assert.equal(parseRetryAfter(null, now), null);
  });

  it("remembers the last disk-write error for the heartbeat (CR-053)", async () => {
    clearDiskError();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "edge-util-"));
    try {
      // A file where the folder should be: not a disk error, nothing kept
      await fs.writeFile(path.join(dir, "file"), "x");
      await assert.rejects(writeJsonAtomic(path.join(dir, "file", "a.json"), {}));
      assert.equal(lastDiskWriteError(), null);
      noteDiskError("rtsp://admin:secret@10.0.0.5/stream1: No space left on device", 123);
      assert.deepEqual(lastDiskWriteError(), {
        message: "rtsp://admin:***@10.0.0.5/stream1: No space left on device",
        atMs: 123,
      });
      clearDiskError();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("truncate keeps reasons within 255 chars", () => {
    assert.equal(truncate("x".repeat(300)).length, 255);
    assert.equal(truncate("  ok "), "ok");
  });
});
