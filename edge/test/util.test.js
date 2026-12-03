import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { backoffMs, maskCredentials, registerUrlPassword, safeId, truncate } from "../src/util.js";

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

  it("backoffMs doubles and caps", () => {
    assert.deepEqual(
      [1, 2, 3, 4, 5, 6].map((n) => backoffMs(n, 2000, 30_000)),
      [2000, 4000, 8000, 16_000, 30_000, 30_000]
    );
  });

  it("truncate keeps reasons within 255 chars", () => {
    assert.equal(truncate("x".repeat(300)).length, 255);
    assert.equal(truncate("  ok "), "ok");
  });
});
