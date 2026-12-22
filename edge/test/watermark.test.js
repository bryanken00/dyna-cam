// CR-065 / PLAN-014 — DGSports' watermark on game videos and saves: when the box
// encodes (and when it copies as before), the ffmpeg arguments, the fallback to a
// copy when the encode fails, the logo download, and what reaches the API.
// CR-066: up to two logos, each in its own corner.

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { sendToDrive } from "../src/drive.js";
import {
  buildGameEncodeArgs,
  encodeTimeoutMs,
  overlayPosition,
  planGameOutput,
  usableLogos,
  watermarkLayout,
  watermarkStatus,
  writeGameFile,
} from "../src/game.js";
import { DeviceSync } from "../src/sync.js";
import { VideoStore } from "../src/videos.js";

const silent = { info() {}, warn() {}, error() {}, debug() {} };
const WM = { path: "/data/watermark/logo.png", corner: "BR", widthPercent: 12, opacity: 85 };

describe("planGameOutput / watermarkStatus", () => {
  it("encodes only with the watermark on, a usable logo and a hardware encoder", () => {
    assert.deepEqual(planGameOutput({ watermark: WM, encoder: "h264_qsv" }), { mode: "encode" });
    assert.deepEqual(planGameOutput({ watermark: WM, encoder: "h264_vaapi" }), { mode: "encode" });
    assert.deepEqual(planGameOutput({ watermark: null, encoder: "h264_qsv" }), {
      mode: "copy",
      reason: "off",
    });
    assert.deepEqual(planGameOutput({ watermark: { ...WM, path: null }, encoder: "h264_qsv" }), {
      mode: "copy",
      reason: "no-logo",
    });
    assert.deepEqual(planGameOutput({ watermark: WM, encoder: "libx264" }), {
      mode: "copy",
      reason: "no-encoder",
    });
    assert.deepEqual(planGameOutput({ watermark: WM, encoder: null }), {
      mode: "copy",
      reason: "no-encoder",
    });
  });

  it("uses the CPU only with WATERMARK_SOFTWARE", () => {
    assert.deepEqual(planGameOutput({ watermark: WM, encoder: "libx264", allowSoftware: true }), {
      mode: "encode",
    });
  });

  it("names the state for the heartbeat", () => {
    assert.equal(watermarkStatus({ watermark: WM, encoder: "h264_qsv" }), "on");
    assert.equal(watermarkStatus({ watermark: null, encoder: "h264_qsv" }), "off");
    assert.equal(
      watermarkStatus({ watermark: { ...WM, path: null }, encoder: "h264_qsv" }),
      "no-logo"
    );
    assert.equal(watermarkStatus({ watermark: WM, encoder: "libx264" }), "no-encoder");
  });
});

describe("watermark layout and position", () => {
  it("sizes the logo as a share of the width (even, 6–20 %) with a small margin", () => {
    assert.deepEqual(watermarkLayout(1920, 12), { logoWidth: 230, margin: 38 });
    assert.deepEqual(watermarkLayout(1280, 10), { logoWidth: 128, margin: 26 });
    assert.equal(watermarkLayout(1920, 50).logoWidth, 384, "at most 20 %");
    assert.equal(watermarkLayout(1920, 1).logoWidth, 116, "at least 6 %");
    assert.equal(watermarkLayout(320, 12).margin, 8, "never under 8 px");
  });

  it("places it in each corner, bottom-right by default", () => {
    assert.equal(overlayPosition("BR", 20), "x=W-w-20:y=H-h-20");
    assert.equal(overlayPosition("BL", 20), "x=20:y=H-h-20");
    assert.equal(overlayPosition("TR", 20), "x=W-w-20:y=20");
    assert.equal(overlayPosition("TL", 20), "x=20:y=20");
    assert.equal(overlayPosition("??", 20), "x=W-w-20:y=H-h-20");
  });
});

describe("buildGameEncodeArgs", () => {
  const common = {
    listPath: "/j/list.ffconcat",
    cutMs: 600_500,
    outPath: "/j/game.mp4",
    logoPath: "/data/watermark/logo.png",
    videoWidth: 1920,
    corner: "TL",
    widthPercent: 10,
    opacity: 70,
  };
  const after = (args, flag) => args[args.indexOf(flag) + 1];

  it("overlays the logo, encodes the video, copies the audio, keeps the end and faststart", () => {
    const args = buildGameEncodeArgs({ ...common, encoder: "h264_qsv" });
    assert.deepEqual(args.slice(args.indexOf("-f"), args.indexOf("-f") + 6), [
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      "/j/list.ffconcat",
    ]);
    assert.equal(after(args, "-i", 2), "/j/list.ffconcat");
    assert.ok(args.includes("/data/watermark/logo.png"));
    const filter = after(args, "-filter_complex");
    assert.match(filter, /\[1:v\]scale=192:-2,format=rgba,colorchannelmixer=aa=0\.70\[logo\]/);
    assert.match(filter, /overlay=x=38:y=38:format=auto,format=nv12\[v\]$/);
    assert.doesNotMatch(filter, /drawtext/);
    assert.equal(after(args, "-c:v"), "h264_qsv");
    assert.equal(after(args, "-b:v"), "3000k");
    assert.equal(after(args, "-maxrate"), "4000k");
    assert.equal(after(args, "-c:a"), "copy");
    assert.equal(after(args, "-bsf:a"), "aac_adtstoasc");
    assert.equal(after(args, "-t"), "600.500");
    assert.equal(after(args, "-movflags"), "+faststart");
    assert.equal(args.at(-1), "/j/game.mp4");
    assert.equal(args.includes("-b:a"), false, "audio is copied, never re-encoded");
    assert.equal(args.includes("-vf"), false);
  });

  it("CR-066: lays two logos over the video, each in its corner, size and opacity", () => {
    const args = buildGameEncodeArgs({
      ...common,
      encoder: "h264_qsv",
      logos: [
        { path: "/w/logo.png", corner: "BR", widthPercent: 12, opacity: 85 },
        { path: "/w/logo-2.png", corner: "BL", widthPercent: 16, opacity: 60 },
      ],
    });
    // Both logo files are inputs 1 and 2, after the concat list
    const inputs = args.flatMap((a, i) => (a === "-i" ? [args[i + 1]] : []));
    assert.deepEqual(inputs, ["/j/list.ffconcat", "/w/logo.png", "/w/logo-2.png"]);
    const filter = after(args, "-filter_complex");
    assert.match(filter, /\[1:v\]scale=230:-2,format=rgba,colorchannelmixer=aa=0\.85\[logo1\]/);
    assert.match(filter, /\[2:v\]scale=308:-2,format=rgba,colorchannelmixer=aa=0\.60\[logo2\]/);
    assert.match(filter, /\[base0\]\[logo1\]overlay=x=W-w-38:y=H-h-38:format=auto\[base1\]/);
    assert.match(filter, /\[base1\]\[logo2\]overlay=x=38:y=H-h-38:format=auto,format=nv12\[v\]$/);
    assert.equal(after(args, "-c:a"), "copy");
  });

  it("CR-066: never more than two logos", () => {
    const logo = { path: "/w/l.png", corner: "BR", widthPercent: 12, opacity: 85 };
    const args = buildGameEncodeArgs({ ...common, encoder: "h264_qsv", logos: [logo, logo, logo] });
    assert.equal(args.filter((a) => a === "-i").length, 3);
  });

  it("uses each encoder's own options", () => {
    const vaapi = buildGameEncodeArgs({
      ...common,
      encoder: "h264_vaapi",
      vaapiDevice: "/dev/dri/x",
    });
    assert.equal(after(vaapi, "-vaapi_device"), "/dev/dri/x");
    assert.ok(vaapi.indexOf("-vaapi_device") < vaapi.indexOf("-f"), "an input option");
    assert.match(after(vaapi, "-filter_complex"), /format=nv12,hwupload\[v\]$/);
    const x264 = buildGameEncodeArgs({ ...common, encoder: "libx264" });
    assert.equal(after(x264, "-crf"), "23");
    assert.equal(after(x264, "-maxrate"), "4000k");
    assert.match(after(x264, "-filter_complex"), /format=yuv420p\[v\]$/);
  });

  it("leaves -t out without a cut", () => {
    const args = buildGameEncodeArgs({ ...common, cutMs: undefined, encoder: "h264_qsv" });
    assert.equal(args.includes("-t"), false);
  });

  it("gives a long game time to encode", () => {
    assert.equal(encodeTimeoutMs(60_000), 30 * 60_000, "never under the copy's limit");
    assert.equal(encodeTimeoutMs(3 * 3600_000), 6 * 3600_000 + 10 * 60_000);
  });
});

describe("writeGameFile", () => {
  const entry = { sessionVideoId: "sv-1", windowStartMs: 0, windowEndMs: 3600_000 };
  const settings = { ffmpegPath: "ffmpeg", ffprobePath: "ffprobe", vaapiDevice: "/dev/dri/r" };
  const base = {
    listPath: "/j/list",
    firstSegment: "/j/parts/1.ts",
    cutMs: 1000,
    videoPath: "/nope/game.mp4",
  };

  const runner = (failEncode = false) => {
    const calls = [];
    const run = async (_bin, args, opts) => {
      const encode = args.includes("-filter_complex");
      calls.push({ encode, timeoutMs: opts.timeoutMs });
      if (encode && failEncode) throw new Error("qsv: device busy");
    };
    return { calls, run };
  };

  it("encodes with the logo when it can", async () => {
    const { calls, run } = runner();
    const marked = await writeGameFile({
      ...base,
      entry,
      ctx: {
        settings,
        watermark: WM,
        encoder: "h264_qsv",
        runFfmpeg: run,
        probeVideo: async () => ({ width: 1920 }),
        log: silent,
      },
    });
    assert.equal(marked, true);
    assert.deepEqual(calls, [{ encode: true, timeoutMs: 2 * 3600_000 + 10 * 60_000 }]);
  });

  it("CR-066: encodes with both logos; a logo not downloaded yet is left out", async () => {
    let seen;
    const run = async (_bin, args) => {
      if (args.includes("-filter_complex")) seen = args;
    };
    const marked = await writeGameFile({
      ...base,
      entry,
      ctx: {
        settings,
        watermark: { logos: [WM, { ...WM, path: null, corner: "BL" }] },
        encoder: "h264_qsv",
        runFfmpeg: run,
        probeVideo: async () => ({ width: 1920 }),
        log: silent,
      },
    });
    assert.equal(marked, true);
    assert.equal(seen.filter((a) => a === "-i").length, 2, "the list and the one usable logo");
    assert.equal(
      planGameOutput({ watermark: { logos: [{ ...WM, path: null }] }, encoder: "h264_qsv" }).reason,
      "no-logo"
    );
  });

  it("copies as before when it's off or there's no hardware encoder", async () => {
    for (const ctx of [
      { watermark: null, encoder: "h264_qsv" },
      { watermark: WM, encoder: "libx264" },
      { watermark: { ...WM, path: null }, encoder: "h264_qsv" },
    ]) {
      const { calls, run } = runner();
      const marked = await writeGameFile({
        ...base,
        entry,
        ctx: { ...ctx, settings, runFfmpeg: run, log: silent },
      });
      assert.equal(marked, false);
      assert.deepEqual(
        calls.map((c) => c.encode),
        [false]
      );
    }
  });

  it("falls back to the copy once when the encode fails — the video is never lost", async () => {
    const { calls, run } = runner(true);
    const warnings = [];
    const marked = await writeGameFile({
      ...base,
      entry,
      ctx: {
        settings,
        watermark: WM,
        encoder: "h264_qsv",
        runFfmpeg: run,
        probeVideo: async () => ({ width: 1920 }),
        log: { ...silent, warn: (msg) => warnings.push(msg) },
      },
    });
    assert.equal(marked, false);
    assert.deepEqual(
      calls.map((c) => c.encode),
      [true, false]
    );
    assert.match(warnings[0], /watermark failed — sending the video without it/);
  });

  it("doesn't turn a stop into a copy", async () => {
    const { calls, run } = runner(true);
    const abort = new AbortController();
    abort.abort();
    await assert.rejects(
      writeGameFile({
        ...base,
        entry,
        ctx: {
          settings,
          watermark: WM,
          encoder: "h264_qsv",
          runFfmpeg: run,
          probeVideo: async () => ({ width: 1920 }),
          signal: abort.signal,
          log: silent,
        },
      })
    );
    assert.deepEqual(
      calls.map((c) => c.encode),
      [true]
    );
  });
});

describe("DeviceSync watermark", () => {
  let dir;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "wm-sync-"));
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  const make = (download) => {
    const downloads = [];
    const sync = new DeviceSync({
      api: {
        downloadFile: async (url, dest) => {
          downloads.push(url);
          if (download === "fail") throw new Error("403");
          await fs.writeFile(dest, "png");
        },
      },
      recorders: {},
      settings: { dataDir: dir, ffprobePath: process.execPath },
      agentVersion: "1.0.0",
      log: silent,
    });
    sync.encoder = "h264_qsv";
    return { sync, downloads };
  };
  const wm = (logoPath = "/public/uploads/admin/platform/watermark/a.png") => ({
    logoUrl: `${logoPath}?expires=1&signature=x`,
    corner: "TR",
    widthPercent: 10,
    opacity: 70,
  });

  it("is off without a watermark in /config", async () => {
    const { sync } = make();
    await sync.updateWatermark(null);
    assert.equal(sync.gameWatermark, null);
    assert.equal(sync.watermarkState, "off");
  });

  it("downloads the logo once per path, keeps the options fresh, and turns off", async () => {
    // A stand-in ffprobe that reads any file as a 400×80 PNG
    const probe = path.join(dir, "ffprobe");
    await fs.writeFile(
      probe,
      `#!/bin/sh\necho '{"streams":[{"width":400,"height":80,"codec_name":"png"}]}'\n`,
      { mode: 0o755 }
    );
    const { sync, downloads } = make();
    sync.settings = { dataDir: dir, ffprobePath: probe };
    await sync.updateWatermark(wm());
    assert.equal(sync.watermarkState, "on");
    const logo = path.join(dir, "watermark", "logo.png");
    assert.deepEqual(sync.gameWatermark, {
      logos: [{ path: logo, corner: "TR", widthPercent: 10, opacity: 70 }],
    });
    // A new signature on the same file: no download, new options kept
    await sync.updateWatermark({ ...wm(), logoUrl: `${wm().logoUrl}2`, corner: "BL" });
    assert.equal(downloads.length, 1);
    assert.equal(sync.gameWatermark.logos[0].corner, "BL");
    // A new logo: downloaded again
    await sync.updateWatermark(wm("/public/uploads/admin/platform/watermark/b.png"));
    assert.equal(downloads.length, 2);
    // Off: the logo is removed
    await sync.updateWatermark(null);
    assert.equal(sync.watermarkState, "off");
    await assert.rejects(fs.access(logo));
  });

  it("a logo ffprobe can't read isn't used", async () => {
    const { sync } = make();
    sync.settings = { dataDir: dir, ffprobePath: path.join(dir, "no-such-ffprobe") };
    await sync.updateWatermark(wm());
    assert.equal(sync.watermarkState, "no-logo");
    await assert.rejects(fs.access(path.join(dir, "watermark", "logo.png")));
  });

  it("goes without when the download fails (no-logo), and tries again next time", async () => {
    const { sync, downloads } = make("fail");
    await sync.updateWatermark(wm());
    assert.equal(sync.watermarkState, "no-logo");
    assert.deepEqual(sync.gameWatermark, {
      logos: [{ path: null, corner: "TR", widthPercent: 10, opacity: 70 }],
    });
    await sync.updateWatermark(wm());
    assert.equal(downloads.length, 2);
  });

  it("from the cache uses the logo already on disk", async () => {
    const { sync } = make();
    await fs.mkdir(path.join(dir, "watermark"), { recursive: true });
    await fs.writeFile(path.join(dir, "watermark", "logo.png"), "png");
    await sync.updateWatermark(
      { key: "/a.png", corner: "BL", widthPercent: 8, opacity: 90 },
      { fromCache: true }
    );
    assert.equal(sync.watermarkState, "on");
    assert.deepEqual(sync.gameWatermark, {
      logos: [
        { path: path.join(dir, "watermark", "logo.png"), corner: "BL", widthPercent: 8, opacity: 90 },
      ],
    });
  });

  it("CR-066: downloads two logos, keeps both offline, and drops the second when it goes", async () => {
    const probe = path.join(dir, "ffprobe");
    await fs.writeFile(
      probe,
      `#!/bin/sh\necho '{"streams":[{"width":400,"height":80,"codec_name":"png"}]}'\n`,
      { mode: 0o755 }
    );
    const { sync, downloads } = make();
    sync.settings = { dataDir: dir, ffprobePath: probe };
    const two = {
      ...wm(),
      logos: [
        { ...wm(), corner: "BR" },
        { ...wm("/public/uploads/admin/platform/watermark/venue.png"), corner: "BL", widthPercent: 16, opacity: 60 },
      ],
    };
    await sync.updateWatermark(two);
    assert.equal(downloads.length, 2);
    assert.equal(sync.watermarkState, "on");
    const second = path.join(dir, "watermark", "logo-2.png");
    assert.deepEqual(sync.gameWatermark.logos, [
      { path: path.join(dir, "watermark", "logo.png"), corner: "BR", widthPercent: 10, opacity: 70 },
      { path: second, corner: "BL", widthPercent: 16, opacity: 60 },
    ]);
    // Offline after a restart: the cache's options and the files on disk
    const cached = JSON.parse(JSON.stringify(sync.watermark));
    const again = make().sync;
    await again.updateWatermark({ logos: cached.logos }, { fromCache: true });
    assert.deepEqual(again.gameWatermark, sync.gameWatermark);
    // Logo 2 removed in Admin: only the first, and its file is gone
    await sync.updateWatermark({ ...wm(), logos: [{ ...wm(), corner: "BR" }] });
    assert.equal(sync.gameWatermark.logos.length, 1);
    await assert.rejects(fs.access(second));
    assert.equal(downloads.length, 2, "logo 1 isn't downloaded again");
  });

  it("CR-066: one logo that fails still lets the other through", async () => {
    const probe = path.join(dir, "ffprobe");
    await fs.writeFile(
      probe,
      `#!/bin/sh\necho '{"streams":[{"width":400,"height":80,"codec_name":"png"}]}'\n`,
      { mode: 0o755 }
    );
    const { sync } = make();
    sync.settings = { dataDir: dir, ffprobePath: probe };
    sync.api.downloadFile = async (url, dest) => {
      if (url.includes("venue")) throw new Error("404");
      await fs.writeFile(dest, "png");
    };
    await sync.updateWatermark({
      ...wm(),
      logos: [wm(), { ...wm("/public/uploads/admin/platform/watermark/venue.png"), corner: "BL" }],
    });
    assert.equal(sync.watermarkState, "on");
    assert.equal(usableLogos(sync.gameWatermark).length, 1);
  });

  it("without a hardware encoder says no-encoder", async () => {
    const { sync } = make();
    sync.encoder = "libx264";
    await fs.mkdir(path.join(dir, "watermark"), { recursive: true });
    await fs.writeFile(path.join(dir, "watermark", "logo.png"), "png");
    await sync.updateWatermark(
      { key: "/a.png", corner: "BR", widthPercent: 12, opacity: 85 },
      { fromCache: true }
    );
    assert.equal(sync.watermarkState, "no-encoder");
  });
});

describe("watermarked reaches the API", () => {
  it("drive-session carries watermarked when known", async () => {
    const bodies = [];
    const api = {
      openDriveSession: async (_id, body) => {
        bodies.push(body);
        return { drive: false, reason: "NO_DRIVE", keepUntilMs: 1 };
      },
    };
    const file = { videoPath: "/x", sizeBytes: 10, durationSeconds: 5, gaps: [] };
    await sendToDrive({ api, id: "sv", file: { ...file, watermarked: true } });
    await sendToDrive({ api, id: "sv", file });
    assert.equal(bodies[0].watermarked, true);
    assert.equal(bodies[1].watermarked, null);
  });

  it("the kept-video store remembers it", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "wm-videos-"));
    try {
      const store = new VideoStore({ dir: path.join(dir, "videos"), api: {}, log: silent });
      await store.load();
      const made = path.join(dir, "game.mp4");
      await fs.writeFile(made, "mp4");
      const kept = await store.adopt("sv-9", {
        videoPath: made,
        sizeBytes: 3,
        durationSeconds: 1,
        gaps: [],
        watermarked: true,
      });
      assert.equal(kept.watermarked, true);
      // …and after a restart (videos.json)
      const again = new VideoStore({ dir: path.join(dir, "videos"), api: {}, log: silent });
      await again.load();
      assert.equal(again.get("sv-9").watermarked, true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
