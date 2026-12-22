/**
 * Local smoke test — no API, no real camera. ~2 minutes.
 *
 *   npm run smoke                        # ENCODER=auto
 *   npm run smoke -- --encoder libx264   # force an encoder
 *   npm run smoke -- --keep              # keep the temp folder to look at the files
 *   npm run smoke -- --bursty            # feed the camera in ~1 s bursts (bad Wi-Fi)
 *   npm run smoke -- --no-stream         # skip the RTMP restreams
 *
 * 1. Makes two fake cameras for ONE court: a Tapo-like H.264 High 1280x720@30
 *    with keyframes at irregular intervals (2.1 s … 6.1 s) + G.711 A-law 8 kHz
 *    audio (camera 1), and a 1280x720@25 camera without audio (camera 2).
 *    Camera 1's timestamps jump like a Tapo's over RTSP with sound (BUG-053:
 *    +0.39 s every other 15 frames, +0.30 s every other 6 audio packets), so
 *    the recorder has to make them steady again.
 * 2. Plays each in real time into its own REAL CourtRecorder (only the RTSP
 *    input options are swapped for a pipe), so segments, segments.csv,
 *    index.json and the wall-clock stamping are the production ones.
 * 3. Cuts a 65 s clip with makeClip() + a PNG logo: both cameras stacked,
 *    1280x1440, H.264 + AAC (camera 1's sound), every frame, moov before mdat
 *    (faststart), JPEG thumbnail.
 * 4. Camera setup: reads camera 1's details and a preview JPEG from the
 *    latest closed segment (no camera connection).
 * 5. Whole-game videos (CR-006): the window [20 s, 80 s] copied into one mp4
 *    per camera with makeGameFile() — a one-camera job (`camera: 0`, camera
 *    1's buffer) and a `camera: 2` job: h264, faststart, duration ≈ the
 *    window, codec parameters equal to the recorded segments (no re-encode),
 *    JPEG thumbnail, and steady frames (BUG-053: no two frames on one moment,
 *    no frame held for more than 3 frame times). Then uploadGameFile() sends each to a tiny local HTTP
 *    stand-in for /game-videos/:id/start|chunk|finish (1 MiB chunks there),
 *    which forces one OFFSET_MISMATCH and drops one connection mid-chunk; the
 *    reassembled bytes must equal the file. CR-040: camera 1's file is also
 *    sent with sendToDrive() through a stand-in for the API's Drive routes and
 *    Google's resumable session (256 KiB chunks, one short write, one dropped
 *    connection, resumed via a status PUT in the same session, no token sent
 *    to Google); the bytes must equal the file.
 * 5b. CR-065 watermark: the same window made again with DGSports' watermark
 *    (the PNG logo, bottom-right) with the box's encoder: h264 1280x720,
 *    faststart, ≈ the window, AAC kept, the logo's colour in the bottom-right
 *    corner (and not in the top-left), `watermarked: true`. Then with an encoder
 *    this machine doesn't have (h264_qsv on a Mac): the encode fails and the
 *    game is copied instead (`watermarked: false`, codec parameters = the recording).
 *    CR-066: two logos — bottom-right and bottom-left both carry the logo.
 * 6. Live view: 25 s in, the LAN live server serves the court's buffer as
 *    HLS; ffprobe plays the signed playlist URL and the video clock must run
 *    on across segments (each file restarts at 0 on disk), a bad signature
 *    403s, and camera 2's playlist (/cam2/) is served.
 * 7. Restreams (skip with --no-stream) to local RTMP listeners: the court's
 *    venue stream STACKED (1280x1440, encoded) and a player's stream (CAM1,
 *    copied) go live; the venue stream's layout is then changed to CAM2 and
 *    goes live again (1280x720) — and neither recorder is ever restarted.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { MediaProbe, PreviewSender } from "../src/camera.js";
import { createApi } from "../src/api.js";
import { detectEncoder, makeClip } from "../src/clipper.js";
import { probeFile, runFfmpeg } from "../src/ffmpeg.js";
import { sendToDrive } from "../src/drive.js";
import { makeGameFile, uploadGameFile } from "../src/game.js";
import { createLiveServer, liveSegmentCount, signLive } from "../src/live.js";
import { createLogger } from "../src/log.js";
import { CourtRecorder } from "../src/recorder.js";
import { Restreams } from "../src/restream.js";
import { loadTimeline } from "../src/segments.js";
import { sleep } from "../src/util.js";

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const option = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";
const SOURCE_SECONDS = 88;
const log = createLogger("smoke");

const fail = (message) => {
  throw new Error(`SMOKE FAILED: ${message}`);
};

/** Keyframe times like a Tapo C200: mostly ~2 s, sometimes 6 s. */
function keyframeTimes(total) {
  const pattern = [2.1, 2.05, 2.1, 6.1, 2.2, 1.7, 2.1, 2.0];
  const times = [0];
  for (let i = 0; times.at(-1) < total; i += 1)
    times.push(+(times.at(-1) + pattern[i % pattern.length]).toFixed(2));
  return times.join(",");
}

async function makeCamera(dir) {
  const file = path.join(dir, "camera.mkv");
  await runFfmpeg(FFMPEG, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=1280x720:rate=30",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=880:sample_rate=8000",
    "-t",
    String(SOURCE_SECONDS),
    "-map",
    "0:v",
    "-map",
    "1:a",
    "-pix_fmt",
    "yuv420p",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-profile:v",
    "high",
    "-bf",
    "0",
    "-g",
    "1000",
    "-sc_threshold",
    "0",
    "-force_key_frames",
    keyframeTimes(SOURCE_SECONDS),
    "-c:a",
    "pcm_alaw",
    "-ac",
    "1",
    file,
  ]);
  const logo = path.join(dir, "logo.png");
  await runFfmpeg(FFMPEG, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=0xFF6600@0.85:s=400x160,format=rgba",
    "-frames:v",
    "1",
    logo,
  ]);
  // Camera 2: another angle, 25 fps, keyframe every 2 s, no microphone
  const file2 = path.join(dir, "camera2.mkv");
  await runFfmpeg(FFMPEG, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=1280x720:rate=25",
    "-t",
    String(SOURCE_SECONDS),
    "-pix_fmt",
    "yuv420p",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-bf",
    "0",
    "-g",
    "50",
    file2,
  ]);
  return { file, file2, logo };
}

const inputFormat = () => (flag("--bursty") ? "matroska" : "nut");

/**
 * BUG-053: input bitstream filters that make a fake camera's timestamps jump
 * the way ffmpeg's RTSP reader makes a Tapo's (video and sound) jump.
 */
const TAPO_JUMPS = [
  "-bsf:v",
  "setts=ts='if(eq(TS\\,NOPTS)\\,TS\\,TS+if(mod(floor(N/15)\\,2)\\,0.39/TB\\,0))'",
  "-bsf:a",
  "setts=ts='if(eq(TS\\,NOPTS)\\,TS\\,TS+if(mod(floor(N/6)\\,2)\\,0.30/TB\\,0))'",
];

/**
 * spawn() stand-in for the recorder: same arguments, except the RTSP-only
 * input options are dropped and the input is a real-time pipe from the file
 * (with `jumps`, timestamps that jump like a Tapo's — BUG-053).
 */
function pipedSpawn(cameraFile, { format = inputFormat(), jumps = false } = {}) {
  return (bin, args) => {
    const out = [];
    for (let i = 0; i < args.length; i += 1) {
      if (args[i] === "-rtsp_transport" || args[i] === "-timeout" || args[i] === "-stimeout") {
        i += 1;
      } else if (args[i] === "-i") {
        out.push(...(jumps ? TAPO_JUMPS : []), "-f", format, "-i", "pipe:0");
        i += 1;
      } else {
        out.push(args[i]);
      }
    }
    // NUT hands each packet over as it is paced out, like RTP does; --bursty
    // uses MKV clusters instead (packets arrive in ~1 s bursts, like bad Wi-Fi)
    const producer = spawn(
      FFMPEG,
      ["-hide_banner", "-loglevel", "error", "-re", "-i", cameraFile, "-c", "copy"].concat([
        "-flush_packets",
        "1",
        "-f",
        format,
        "pipe:1",
      ]),
      { stdio: ["ignore", "pipe", "inherit"] }
    );
    const recorder = spawn(bin, out, { stdio: ["pipe", "ignore", "pipe"] });
    producer.stdout.pipe(recorder.stdin);
    recorder.stdin.on("error", () => {});
    recorder.on("close", () => producer.kill("SIGKILL"));
    return recorder;
  };
}

/** Top-level MP4 boxes in order (to check moov comes before mdat). */
async function topLevelBoxes(file) {
  const handle = await fs.open(file, "r");
  const boxes = [];
  try {
    const { size } = await handle.stat();
    let offset = 0;
    const header = Buffer.alloc(16);
    while (offset < size && boxes.length < 20) {
      await handle.read(header, 0, 16, offset);
      let boxSize = header.readUInt32BE(0);
      const type = header.toString("latin1", 4, 8);
      if (boxSize === 1) boxSize = Number(header.readBigUInt64BE(8));
      if (boxSize < 8) break;
      boxes.push(type);
      offset += boxSize;
    }
  } finally {
    await handle.close();
  }
  return boxes;
}

/** The pass/fail rules for the finished clip. */
function check({ info, video, audio, boxes, frames, videoStart, thumb }) {
  if (Math.abs(info.duration - 65) > 1.5) fail(`duration ${info.duration}s, expected ≈ 65s`);
  // Both cameras stacked: 1280×720 each
  if (video?.codec !== "h264" || video.width !== 1280 || video.height !== 1440)
    fail(`video stream ${JSON.stringify(video)} — expected the stacked 1280x1440`);
  if (audio?.codec !== "aac")
    fail(`audio stream ${JSON.stringify(audio)} — the camera's A-law audio did not survive`);
  if (boxes.indexOf("moov") === -1 || boxes.indexOf("moov") > boxes.indexOf("mdat"))
    fail("moov is not before mdat (no faststart)");
  // Stacked at the slower camera's 25 fps: a smooth clip keeps (nearly) every frame
  if (frames < 65 * 25 * 0.95)
    fail(`only ${frames} video frames — frames were dropped (choppy clip)`);
  if (videoStart > 0.2) fail(`video starts ${videoStart}s into the clip`);
  if (!thumb || thumb[0] !== 0xff || thumb[1] !== 0xd8 || thumb[2] !== 0xff)
    fail("thumbnail is not a JPEG");
}

const VENUE_URL = "rtmp://127.0.0.1:19350/live/venue-key-9876";
const PLAYER_URL = "rtmp://127.0.0.1:19351/live/player-key-4321";

/** ffmpeg as a one-shot RTMP server, writing what it receives to an MPEG-TS file. */
const rtmpReceiver = (file, rtmpUrl) =>
  spawn(
    FFMPEG,
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-listen",
      "1",
      "-i",
      rtmpUrl,
      "-c",
      "copy",
      "-f",
      "mpegts",
      file,
    ],
    {
      stdio: ["ignore", "ignore", "ignore"],
    }
  );

/** Phase 6: the LAN live view over the court-smoke buffer, read by ffprobe like a player. */
async function livePhase({ bufferRoot, recorders, encoder }) {
  await sleep(25_000);
  const key = "5".repeat(64);
  // CR-014: the box lists about a minute (LIVE_DVR_SECONDS=60) so the device can rewind
  const server = createLiveServer({
    bufferDir: bufferRoot,
    key,
    log: createLogger("live"),
    segmentCount: liveSegmentCount(60, 2),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const exp = Math.floor(Date.now() / 1000) + 300;
    const base = `http://127.0.0.1:${server.address().port}/live/court-smoke/index.m3u8`;
    const url = `${base}?exp=${exp}&sig=${signLive(key, "court-smoke", exp)}`;
    const first = await (await fetch(url)).text();
    const bad = await fetch(`${base}?exp=${exp}&sig=${"0".repeat(64)}`);
    const segments = first.split("\n").filter((l) => l.startsWith("#EXTINF")).length;
    // CR-014: more than the old 5 (≈ 25 s recorded so far, up to a minute is listed)
    if (segments <= 5 || first.includes("#EXT-X-ENDLIST")) fail(`live playlist:\n${first}`);
    if (bad.status !== 403) fail(`a bad live signature answered ${bad.status}`);
    // ffmpeg's HLS reader only accepts segment URIs ending in .ts unless extension_picky is off
    const { stdout } = await runFfmpeg(FFPROBE, [
      "-v",
      "error",
      "-extension_picky",
      "0",
      "-live_start_index",
      "0",
      "-read_intervals",
      "%+7",
      "-show_entries",
      "packet=codec_type,pts_time",
      "-of",
      "csv=p=0",
      url,
    ]);
    const packets = stdout
      .trim()
      .split("\n")
      .map((l) => l.split(","));
    const video = packets.filter(([type]) => type === "video").map(([, pts]) => Number(pts));
    const backwards = video.filter((pts, i) => i > 0 && pts <= video[i - 1]).length;
    const span = video.at(-1) - video[0];
    const audio = packets.filter(([type]) => type === "audio").length;
    const sequence = (text) => Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text)?.[1]);
    // The newest listed segment's number. With CR-014's minute-long window the
    // first one (MEDIA-SEQUENCE) only moves once the window is full
    const newest = (text) =>
      sequence(text) + text.split("\n").filter((l) => l.startsWith("#EXTINF")).length - 1;
    await sleep(5000);
    const second = await (await fetch(url)).text();
    const result =
      `live view: ${segments} segments, newest ${newest(first)} → ${newest(second)} after 5 s; ` +
      `ffprobe read ${video.length} video packets over ${span.toFixed(2)}s (${backwards} going back), ${audio} audio packets`;
    if (video.length < 150 || span < 5) fail(`ffprobe could not play the live view — ${result}`);
    if (backwards) fail(`the live clock jumps back between segments — ${result}`);
    if (!audio) fail(`no audio in the live view — ${result}`);
    if (!(newest(second) > newest(first))) fail(`the live view did not move on — ${result}`);
    log.info(result);
    const cam2 = await fetch(url.replace("/court-smoke/", "/court-smoke/cam2/"));
    const cam2Text = await cam2.text();
    if (cam2.status !== 200 || !cam2Text.includes("#EXTINF")) {
      fail(`camera 2's live playlist answered ${cam2.status}`);
    }
    if (!flag("--no-stream")) {
      const port = server.address().port;
      await restreamPhase({ port, key, workDir: path.dirname(bufferRoot), recorders, encoder });
    }
  } finally {
    server.close();
  }
}

/** Tick the streams until `done()` or `ms` pass. */
async function tickUntil(streams, done, ms) {
  for (const end = Date.now() + ms; Date.now() < end && !done();) {
    await streams.tick();
    await sleep(1000);
  }
}

const probeReceived = async (file) => {
  const got = await probeFile(FFPROBE, file).catch(() => ({ duration: 0, streams: [] }));
  const video = got.streams.find((s) => s.type === "video");
  return {
    ...got,
    video,
    text: `${got.streams.map((s) => s.codec).join("+") || "nothing"} ${video ? `${video.width}x${video.height}` : ""}, ${got.duration.toFixed(1)}s`,
  };
};

/**
 * Phase 7: restreams of the box's own live view (restream.js) to local RTMP
 * listeners — the venue's court stream STACKED, a player's CAM1, then the
 * venue stream switched to CAM2. The recorders must never restart.
 */
async function restreamPhase({ port, key, workDir, recorders, encoder }) {
  const files = ["venue-stacked.ts", "venue-cam2.ts", "player.ts"].map((f) =>
    path.join(workDir, f)
  );
  let venue = rtmpReceiver(files[0], VENUE_URL);
  const player = rtmpReceiver(files[2], PLAYER_URL);
  await sleep(1000);
  const live = {
    settings: { livePort: port },
    localPlaylistUrl: (courtId, exp, camera = 1) =>
      `http://127.0.0.1:${port}/live/${courtId}/${camera === 2 ? "cam2/" : ""}index.m3u8?exp=${exp}&sig=${signLive(key, courtId, exp)}`,
  };
  const [rec1, rec2] = recorders;
  const streams = new Restreams({
    live,
    cameras: () => [
      { camera: 1, up: rec1.state === "ok", fps: 30, hasAudio: true },
      { camera: 2, up: rec2.state === "ok", fps: 25, hasAudio: false },
    ],
    ffmpegPath: FFMPEG,
    encoder,
    log: createLogger("stream"),
  });
  const court = (layout) => [{ courtId: "court-smoke", stream: { rtmpUrl: VENUE_URL, layout } }];
  const now = Date.now();
  streams.setCourts(court("STACKED"));
  streams.setSessions([
    {
      sessionId: "smoke-session",
      courtId: "court-smoke",
      startMs: now - 1000,
      endMs: now + 600_000,
      stream: { url: PLAYER_URL, layout: "CAM1" },
    },
  ]);
  const pids = () => recorders.map((r) => `${r.child?.pid}/${r.spawnCount}`).join(",");
  const pidsBefore = pids();
  const venueLive = () => streams.courtStatus("court-smoke").streamStatus === "live";
  const playerLive = () => streams.statuses()[0]?.status === "live";
  let stacked;
  let switched;
  let playerStatus;
  try {
    await tickUntil(streams, () => venueLive() && playerLive(), 30_000);
    stacked = streams.courtStatus("court-smoke");
    playerStatus = streams.statuses()[0];
    await sleep(3000);
    // The venue switches the court stream to camera 2: only the restream restarts
    venue.kill("SIGKILL");
    await sleep(500);
    venue = rtmpReceiver(files[1], VENUE_URL);
    await sleep(1000);
    streams.setCourts(court("CAM2"));
    await tickUntil(streams, venueLive, 30_000);
    switched = streams.courtStatus("court-smoke");
    await sleep(3000);
  } finally {
    await streams.stopAll();
    await sleep(1000);
    venue.kill("SIGKILL");
    player.kill("SIGKILL");
  }
  const pidsAfter = pids();
  const [gotStacked, gotCam2, gotPlayer] = await Promise.all(files.map(probeReceived));
  const result =
    `restreams: venue STACKED ${stacked?.streamStatus} → listener got ${gotStacked.text}; ` +
    `venue CAM2 ${switched?.streamStatus} → ${gotCam2.text}; player CAM1 ${playerStatus?.status} → ${gotPlayer.text}; ` +
    `recorders (pid/starts) ${pidsBefore} → ${pidsAfter}`;
  if (stacked?.streamStatus !== "live" || gotStacked.video?.height !== 1440) {
    fail(`the stacked venue stream did not work — ${result}`);
  }
  if (!gotStacked.streams.some((st) => st.codec === "aac"))
    fail(`stacked stream has no audio — ${result}`);
  if (switched?.streamStatus !== "live" || gotCam2.video?.height !== 720) {
    fail(`the CAM2 venue stream did not work — ${result}`);
  }
  if (playerStatus?.status !== "live" || gotPlayer.video?.codec !== "h264") {
    fail(`the player stream did not work — ${result}`);
  }
  if (pidsBefore !== pidsAfter || recorders.some((r) => r.spawnCount !== 1)) {
    fail(`a recorder was restarted — ${result}`);
  }
  log.info(result);
}

/** Phase 4: camera details + a preview JPEG, read from the buffer (never from the camera). */
async function cameraSetupPhase({ dir, bufferDir, settings }) {
  const media = await new MediaProbe({ ffprobePath: FFPROBE }).refresh(bufferDir);
  const kept = path.join(dir, "preview-uploaded.jpg");
  const sender = new PreviewSender({
    api: { uploadSnapshot: (_courtId, file) => fs.copyFile(file, kept) },
    courtDir: () => bufferDir,
    settings,
    log: createLogger("preview"),
  });
  sender.setWanted([{ courtId: "court-smoke", previewWanted: true }]);
  const sent = await sender.tick();
  const jpeg = await fs.readFile(kept).catch(() => null);
  const picture = jpeg ? (await probeFile(FFPROBE, kept)).streams[0] : null;
  console.log(
    `camera details: ${JSON.stringify({ video: media?.video, audio: media?.audio })}\n` +
      `preview: sent for ${JSON.stringify(sent)}, ${jpeg ? `${jpeg.length} bytes, ${picture.codec} ${picture.width}x${picture.height}` : "none"}`
  );
  const v = media?.video;
  if (v?.codec !== "h264" || v.width !== 1280 || v.height !== 720 || Math.abs(v.fps - 30) > 1) {
    fail(`camera details ${JSON.stringify(media)}`);
  }
  if (media.audio?.codec !== "aac" || media.audio.sampleRate !== 8000)
    fail(`audio ${JSON.stringify(media.audio)}`);
  if (!jpeg || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || picture.width > 1280)
    fail("no JPEG preview");
}

/** BUG-053: the gaps between video frames, in seconds, in presentation order. */
async function frameSteps(file) {
  const { stdout } = await runFfmpeg(FFPROBE, [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "packet=pts_time",
    "-of",
    "csv=p=0",
    file,
  ]);
  const times = stdout
    .split("\n")
    .map((line) => Number.parseFloat(line))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  return times.slice(1).map((t, i) => t - times[i]);
}

/** Codec parameters of every stream (what a re-encode would change). */
async function streamParams(file) {
  const { stdout } = await runFfmpeg(FFPROBE, [
    "-v",
    "error",
    "-show_entries",
    "stream=codec_type,codec_name,profile,level,width,height,pix_fmt,sample_rate,channels",
    "-of",
    "json",
    file,
  ]);
  return JSON.parse(stdout).streams.map((st) => JSON.stringify(st));
}

/**
 * A tiny stand-in for the API's resumable upload (/game-videos/:id/start,
 * /chunk, /finish): 1 MiB chunks, one forced 409 OFFSET_MISMATCH (it "loses"
 * the chunk it just took) and one connection dropped in the middle of a chunk.
 */
function uploadStandIn() {
  const games = new Map();
  const events = [];
  let chunks = 0;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const match = /^\/api\/v1\/device\/game-videos\/([^/]+)\/(start|chunk|finish|fail)$/.exec(
      url.pathname
    );
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (!match || !req.headers["user-agent"]?.startsWith("DynaCamRecorder/")) {
      req.resume();
      return send(404, { success: false, message: "Not found" });
    }
    const [, id, action] = match;
    const parts = [];
    let seen = 0;
    if (action === "chunk") chunks += 1;
    const dropThis = action === "chunk" && chunks === 4;
    req.on("data", (c) => {
      parts.push(c);
      seen += c.length;
      // A dropped connection: half a chunk arrives, then the line goes dead
      if (dropThis && seen > 300_000 && !req.socket.destroyed) {
        events.push(`dropped connection during chunk ${chunks}`);
        req.socket.destroy();
      }
    });
    req.on("end", () => {
      if (dropThis) return;
      const body = Buffer.concat(parts);
      const game = games.get(id) ?? { size: -1, bytes: [], received: 0, finished: false };
      games.set(id, game);
      if (action === "start") {
        const { sizeBytes } = JSON.parse(body.toString());
        if (sizeBytes !== game.size)
          Object.assign(game, { size: sizeBytes, bytes: [], received: 0 });
        events.push(`start ${id} → has ${game.received}`);
        return send(200, {
          success: true,
          message: "Upload started",
          data: { receivedBytes: game.received, chunkBytes: 1024 * 1024 },
        });
      }
      if (action === "chunk") {
        const offset = Number(url.searchParams.get("offset"));
        if (offset !== game.received) {
          events.push(`chunk @${offset} refused, has ${game.received}`);
          return send(409, {
            success: false,
            message: "Wrong offset",
            code: "OFFSET_MISMATCH",
            data: { receivedBytes: game.received },
          });
        }
        game.bytes.push(body);
        game.received += body.length;
        if (chunks === 2) {
          // Forced OFFSET_MISMATCH: the server "lost" the chunk it just took
          game.bytes.pop();
          game.received -= body.length;
          events.push(`forced OFFSET_MISMATCH at ${offset}`);
          return send(409, {
            success: false,
            message: "Wrong offset",
            code: "OFFSET_MISMATCH",
            data: { receivedBytes: game.received },
          });
        }
        return send(200, { success: true, message: "ok", data: { receivedBytes: game.received } });
      }
      if (action === "finish") {
        if (game.received < game.size) {
          return send(409, {
            success: false,
            message: "Chunks are missing",
            data: { receivedBytes: game.received },
          });
        }
        game.finished = true;
        game.thumbnail = body.includes(Buffer.from('filename="thumb.jpg"'));
        return send(200, { success: true, message: "Game video ready", data: { status: "Ready" } });
      }
      return send(200, { success: true, message: "ok", data: {} });
    });
  });
  return { server, games, events };
}

/** Upload like the job loop does: a network error (status 0) is retried, resuming via /start. */
async function uploadThroughStandIn(standIn, id, made) {
  const api = createApi({
    apiUrl: `http://127.0.0.1:${standIn.server.address().port}`,
    deviceToken: "dcb_smoke_token_123456",
    userAgent: "DynaCamRecorder/smoke",
  });
  for (let attempt = 1; ; attempt += 1) {
    try {
      await uploadGameFile({ api, id, file: made });
      return attempt;
    } catch (err) {
      if (!err.isRetryable || attempt >= 5) throw err;
      log.info(`game upload ${id}: ${err.message} — resuming (attempt ${attempt + 1})`);
    }
  }
}

/**
 * CR-040: a tiny stand-in for the API's Drive routes (/game-videos/:id/
 * drive-session, /progress, /drive-done) and Google's resumable upload session
 * (PUT with Content-Range → 308 Range / 201 { id }), on one port. Google
 * "persists" a little less than it was sent once, and one connection is
 * dropped mid-chunk; the box must resume where Google is, never from zero.
 */
function driveStandIn() {
  const sessions = new Map();
  const events = [];
  let puts = 0;
  let base = "";
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { "Content-Type": "application/json", ...headers });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    const parts = [];
    let seen = 0;
    const google = url.pathname === "/upload/drive/v3/files";
    if (google) puts += 1;
    const dropThis = google && puts === 5;
    req.on("data", (c) => {
      parts.push(c);
      seen += c.length;
      if (dropThis && seen > 100_000 && !req.socket.destroyed) {
        events.push(`dropped connection during PUT ${puts}`);
        req.socket.destroy();
      }
    });
    req.on("end", () => {
      if (dropThis) return;
      const body = Buffer.concat(parts);
      if (google) {
        if (req.headers.authorization) events.push("Authorization sent to Google!");
        const session = sessions.get(url.searchParams.get("upload_id"));
        if (!session) return send(404, { error: { message: "Not Found" } });
        const range = /^bytes (\*|(\d+)-(\d+))\/(\d+)$/.exec(req.headers["content-range"] || "");
        if (!range || Number(range[4]) !== session.size)
          return send(400, { error: { message: "Bad range" } });
        if (range[1] !== "*") {
          const start = Number(range[2]);
          if (start !== session.received) {
            events.push(`PUT @${start} refused, has ${session.received}`);
          } else {
            // Once, Google keeps a little less than it was sent
            const keep = puts === 3 ? body.length - 1000 : body.length;
            if (keep < body.length) events.push(`Google kept ${keep} of ${body.length} bytes`);
            session.bytes.push(body.subarray(0, keep));
            session.received += keep;
          }
        } else {
          events.push(`status → has ${session.received}`);
        }
        if (session.received === session.size) return send(201, { id: `drive${session.id}` });
        return send(
          308,
          undefined,
          session.received ? { Range: `bytes=0-${session.received - 1}` } : {}
        );
      }
      const match =
        /^\/api\/v1\/device\/game-videos\/([^/]+)\/(drive-session|progress|drive-done)$/.exec(
          url.pathname
        );
      if (!match || !req.headers.authorization?.startsWith("Device ")) {
        return send(404, { success: false, message: "Not found" });
      }
      const [, id, action] = match;
      const json = body.length ? JSON.parse(body) : {};
      if (action === "drive-session") {
        let session = [...sessions.values()].find((s) => s.videoId === id);
        if (!session || json.newSession || session.size !== json.sizeBytes) {
          session = {
            id: sessions.size + 1,
            videoId: id,
            size: json.sizeBytes,
            bytes: [],
            received: 0,
          };
          sessions.set(`s${session.id}`, session);
        }
        events.push(`session ${id} → s${session.id}`);
        return send(200, {
          success: true,
          message: "ok",
          data: {
            drive: true,
            uploadUrl: `${base}/upload/drive/v3/files?uploadType=resumable&upload_id=s${session.id}`,
            chunkBytes: 256 * 1024,
            keepUntilMs: Date.now() + 7 * 86_400_000,
          },
        });
      }
      if (action === "progress")
        return send(200, {
          success: true,
          message: "ok",
          data: { receivedBytes: json.uploadedBytes },
        });
      const session = [...sessions.values()].find((s) => s.videoId === id);
      session.doneWith = json.driveFileId;
      return send(200, { success: true, message: "ok", data: { status: "Ready" } });
    });
  });
  return {
    server,
    sessions,
    events,
    setBase: (value) => {
      base = value;
    },
  };
}

/** CR-040: send a made game file to the Drive stand-in like the job loop does (retry → resume). */
async function driveThroughStandIn(made) {
  const standIn = driveStandIn();
  await new Promise((resolve) => standIn.server.listen(0, "127.0.0.1", resolve));
  const apiUrl = `http://127.0.0.1:${standIn.server.address().port}`;
  standIn.setBase(apiUrl);
  try {
    const api = createApi({
      apiUrl,
      deviceToken: "dcb_smoke_token_123456",
      userAgent: "DynaCamRecorder/smoke",
    });
    let attempts = 0;
    let result;
    for (;;) {
      attempts += 1;
      try {
        result = await sendToDrive({ api, id: "smoke-drive", file: made });
        break;
      } catch (err) {
        if (!(err.isRetryable || err.code === "DRIVE_BUSY") || attempts >= 5) throw err;
        log.info(`drive upload: ${err.message} — resuming (attempt ${attempts + 1})`);
      }
    }
    const session = [...standIn.sessions.values()][0];
    const sent = Buffer.concat(session?.bytes ?? []);
    const file = await fs.readFile(made.videoPath);
    console.log(
      `drive upload: ${attempts} attempt(s), ${standIn.sessions.size} session(s), ${sent.length} of ${file.length} bytes, ` +
        `file ${result.driveFileId}\ndrive stand-in log: ${standIn.events.join("; ")}\n`
    );
    if (!sent.equals(file)) fail("the bytes on the Drive stand-in differ from the file");
    if (session.doneWith !== result.driveFileId) fail("drive-done did not name Google's file");
    if (standIn.sessions.size !== 1)
      fail("the dropped connection opened a new session instead of resuming");
    if (attempts < 2) fail("the dropped connection was not resumed");
    if (!standIn.events.some((e) => /^status → has [1-9]/.test(e)))
      fail("the resume did not ask Google where it was");
    if (!standIn.events.some((e) => e.startsWith("Google kept")))
      fail("the short write was never forced");
    if (standIn.events.some((e) => e.startsWith("Authorization")))
      fail("a token was sent to Google");
  } finally {
    standIn.server.close();
  }
}

/** The pass/fail rules for a copied game video. */
function checkGameFile({ camera, info, video, made, boxes, got, want, thumb, steps, result }) {
  if (video?.codec !== "h264" || video.width !== 1280 || video.height !== 720)
    fail(`not the camera's h264 1280x720 — ${result}`);
  // The start is the first segment's keyframe (≤ one segment early), the end the game's end
  if (info.duration < 59 || info.duration > 67.5)
    fail(`duration is not ≈ the 60 s window — ${result}`);
  if (made.durationSeconds < 58 || made.durationSeconds > 60) fail(`durationSeconds — ${result}`);
  if (made.gaps.length) fail(`unexpected gaps — ${result}`);
  if (boxes.indexOf("moov") === -1 || boxes.indexOf("moov") > boxes.indexOf("mdat"))
    fail(`moov is not before mdat (no faststart) — ${result}`);
  if (got.join("|") !== want.join("|"))
    fail(
      `re-encoded? codec parameters differ from the recording:\n${got.join("\n")}\nvs\n${want.join("\n")}`
    );
  // Camera 1 keeps its AAC; camera 2 (no microphone) stays silent, never camera 1's sound
  const hasAudio = info.streams.some((st) => st.type === "audio");
  if (camera === 2 ? hasAudio : !hasAudio) fail(`wrong audio for camera ${camera} — ${result}`);
  if (!thumb || thumb[0] !== 0xff || thumb[1] !== 0xd8 || thumb[2] !== 0xff)
    fail(`thumbnail is not a JPEG — ${result}`);
  // BUG-053: steady frames — none on top of another, none held (camera 1 jumps like a Tapo)
  const frame = 1 / (camera === 2 ? 25 : 30);
  const piled = steps.filter((s) => s < frame / 3).length;
  const held = steps.filter((s) => s > frame * 3).length;
  if (piled || held)
    fail(`unsteady frames: ${piled} on top of another, ${held} held (BUG-053) — ${result}`);
}

/** CR-006: one camera's game window copied into one mp4, checked, then uploaded in chunks. */
async function gameVideo({ dir, bufferDirs, startedAt, settings, camera, standIn }) {
  const id = `smoke-game-cam${camera}`;
  const entry = {
    type: "game",
    sessionVideoId: id,
    courtId: "court-smoke",
    camera,
    windowStartMs: startedAt + 20_000,
    windowEndMs: startedAt + 80_000,
  };
  const t0 = Date.now();
  const made = await makeGameFile(entry, {
    segmentsDirs: bufferDirs,
    courtCameras: [1, 2],
    workDir: path.join(dir, "jobs", id),
    settings,
    log: createLogger("game"),
  });
  const copySeconds = (Date.now() - t0) / 1000;
  if (made.status !== "done")
    fail(`game video (camera ${camera}) not made: ${JSON.stringify(made)}`);
  const info = await probeFile(FFPROBE, made.videoPath);
  const video = info.streams.find((st) => st.type === "video");
  const boxes = await topLevelBoxes(made.videoPath);
  const source = (await loadTimeline(bufferDirs[camera === 2 ? 1 : 0]))[0].path;
  const [got, want] = await Promise.all([streamParams(made.videoPath), streamParams(source)]);
  const thumb = made.thumbnailPath ? await fs.readFile(made.thumbnailPath) : null;
  const steps = await frameSteps(made.videoPath);
  const result =
    `game video camera ${camera}: ${info.duration.toFixed(2)}s (${made.durationSeconds}s recorded, ` +
    `${made.gaps.length} gaps), ${info.streams.map((st) => st.codec).join("+")} ${video?.width}x${video?.height}, ` +
    `${made.sizeBytes} bytes, copied in ${copySeconds.toFixed(1)}s, boxes ${boxes.join(" → ")}, ` +
    `frame steps ${(Math.min(...steps) * 1000).toFixed(1)}–${(Math.max(...steps) * 1000).toFixed(1)} ms`;
  console.log(`\n${result}`);
  checkGameFile({ camera, info, video, made, boxes, got, want, thumb, steps, result });

  const attempts = await uploadThroughStandIn(standIn, id, made);
  const stored = standIn.games.get(id);
  const uploaded = Buffer.concat(stored?.bytes ?? []);
  const file = await fs.readFile(made.videoPath);
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex").slice(0, 16);
  console.log(
    `upload: ${attempts} attempt(s), ${uploaded.length} of ${file.length} bytes, sha256 ${sha(uploaded)} vs ${sha(file)}, ` +
      `thumbnail ${stored?.thumbnail ? "sent" : "missing"}`
  );
  if (!stored?.finished || !uploaded.equals(file)) fail("the uploaded bytes differ from the file");
  if (!stored.thumbnail) fail("the thumbnail was not sent with finish");
  return { info, made, attempts };
}

/** Phase 5: both game videos, uploaded through the stand-in (with a mismatch and a drop); 5b the watermark. */
async function gamePhase({ dir, bufferDirs, startedAt, settings, encoder, logo }) {
  const standIn = uploadStandIn();
  await new Promise((resolve) => standIn.server.listen(0, "127.0.0.1", resolve));
  try {
    const cam1 = await gameVideo({ dir, bufferDirs, startedAt, settings, camera: 0, standIn });
    // CR-040: the same file straight to (a stand-in for) the court's Google Drive
    await driveThroughStandIn(cam1.made);
    const cam2 = await gameVideo({ dir, bufferDirs, startedAt, settings, camera: 2, standIn });
    console.log(`stand-in log: ${standIn.events.join("; ")}\n`);
    if (!standIn.events.some((e) => e.startsWith("forced OFFSET_MISMATCH")))
      fail("the OFFSET_MISMATCH was never forced");
    if (!standIn.events.some((e) => e.startsWith("dropped connection")))
      fail("no connection was dropped — the files are too small for 4 chunks");
    if (cam1.attempts + cam2.attempts < 3) fail("the dropped connection was not resumed");
    // The resume after the drop must not have started over at 0
    if (!standIn.events.some((e) => /^start \S+ → has [1-9]/.test(e)))
      fail(`the upload restarted from 0 after the drop — ${standIn.events.join("; ")}`);
    // CR-065: the same window again with the watermark, and the fallback to a copy
    const marked = await watermarkPhase({
      dir,
      bufferDirs,
      startedAt,
      settings,
      encoder,
      logo,
      copied: cam1.made.videoPath,
    });
    return { cam1, cam2, marked };
  } finally {
    standIn.server.close();
  }
}

/** The average RGB of a w×h box at (x, y) of one frame `atSeconds` into a video. */
function regionColor(file, { x, y, w, h, atSeconds = 30 }) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-ss",
      String(atSeconds),
      "-i",
      file,
      "-frames:v",
      "1",
      "-vf",
      `crop=${w}:${h}:${x}:${y},scale=1:1:flags=area`,
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "-",
    ]);
    const chunks = [];
    child.stdout.on("data", (c) => chunks.push(c));
    child.on("error", reject);
    child.on("close", (code) => {
      const out = Buffer.concat(chunks);
      if (code !== 0 || out.length < 3) reject(new Error(`could not read a frame of ${file}`));
      else resolve([out[0], out[1], out[2]]);
    });
  });
}

const colorDistance = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

/** Phase 5b (CR-065): the game window encoded with the watermark, and the fallback to a copy. */
async function watermarkPhase({ dir, bufferDirs, startedAt, settings, encoder, logo, copied }) {
  const watermark = { path: logo, corner: "BR", widthPercent: 12, opacity: 85 };
  const entry = (id) => ({
    type: "game",
    sessionVideoId: id,
    courtId: "court-smoke",
    camera: 0,
    windowStartMs: startedAt + 20_000,
    windowEndMs: startedAt + 80_000,
  });
  // The box's own encoder; libx264 only because WATERMARK_SOFTWARE is allowed here
  const t0 = Date.now();
  const made = await makeGameFile(entry("smoke-watermark"), {
    segmentsDirs: bufferDirs,
    courtCameras: [1, 2],
    workDir: path.join(dir, "jobs", "smoke-watermark"),
    settings: { ...settings, watermarkSoftware: true },
    watermark,
    encoder,
    log: createLogger("game"),
  });
  const seconds = (Date.now() - t0) / 1000;
  if (made.status !== "done") fail(`watermarked game not made: ${JSON.stringify(made)}`);
  if (made.watermarked !== true) fail(`the game was not watermarked with ${encoder}`);
  const info = await probeFile(FFPROBE, made.videoPath);
  const video = info.streams.find((st) => st.type === "video");
  const boxes = await topLevelBoxes(made.videoPath);
  if (video?.codec !== "h264" || video.width !== 1280 || video.height !== 720)
    fail("the watermarked game is not h264 1280x720");
  if (info.duration < 59 || info.duration > 67.5) fail("the watermarked game is not ≈ the window");
  if (!info.streams.some((st) => st.type === "audio")) fail("the watermarked game lost its sound");
  if (boxes.indexOf("moov") === -1 || boxes.indexOf("moov") > boxes.indexOf("mdat"))
    fail("the watermarked game has no faststart");
  // The logo: 12% of 1280 = 154 px wide (400×160 → 154×62), 26 px from the bottom-right
  const logoBox = { x: 1280 - 26 - 154 + 20, y: 720 - 26 - 62 + 15, w: 110, h: 30 };
  const cornerBox = { x: 26 + 20, y: 26 + 15, w: 110, h: 30 };
  const [markedLogo, plainLogo, markedCorner, plainCorner] = await Promise.all([
    regionColor(made.videoPath, logoBox),
    regionColor(copied, logoBox),
    regionColor(made.videoPath, cornerBox),
    regionColor(copied, cornerBox),
  ]);
  const logoChange = colorDistance(markedLogo, plainLogo);
  const cornerChange = colorDistance(markedCorner, plainCorner);
  console.log(
    `watermarked game: ${info.duration.toFixed(2)}s, ${made.sizeBytes} bytes (copy ${(await fs.stat(copied)).size}), ` +
      `encoded with ${encoder} in ${seconds.toFixed(1)}s; logo corner rgb ${markedLogo} vs ${plainLogo} ` +
      `(Δ ${logoChange}), top-left Δ ${cornerChange}`
  );
  if (logoChange < 40) fail("no logo in the bottom-right corner");
  if (markedLogo[0] < markedLogo[2] + 40) fail("the bottom-right corner isn't the logo's orange");
  if (cornerChange > 25) fail("the top-left corner changed — the logo is in the wrong place");

  // CR-066: two logos, left and right
  const two = await makeGameFile(entry("smoke-watermark-two"), {
    segmentsDirs: bufferDirs,
    courtCameras: [1, 2],
    workDir: path.join(dir, "jobs", "smoke-watermark-two"),
    settings: { ...settings, watermarkSoftware: true },
    watermark: { logos: [watermark, { ...watermark, corner: "BL" }] },
    encoder,
    log: createLogger("game"),
  });
  if (two.status !== "done" || two.watermarked !== true)
    fail(`the two-logo game was not watermarked: ${JSON.stringify(two)}`);
  const leftBox = { x: 26 + 20, y: logoBox.y, w: 110, h: 30 };
  const [twoRight, twoLeft, plainLeft] = await Promise.all([
    regionColor(two.videoPath, logoBox),
    regionColor(two.videoPath, leftBox),
    regionColor(copied, leftBox),
  ]);
  const leftChange = colorDistance(twoLeft, plainLeft);
  console.log(`two logos: bottom-right Δ ${colorDistance(twoRight, plainLogo)}, bottom-left Δ ${leftChange}`);
  if (colorDistance(twoRight, plainLogo) < 40) fail("two logos: none in the bottom-right corner");
  if (leftChange < 40) fail("two logos: none in the bottom-left corner");

  // An encoder this machine can't use: the encode fails and the game is copied instead
  const broken = process.platform === "darwin" ? "h264_qsv" : "h264_videotoolbox";
  const fallback = await makeGameFile(entry("smoke-watermark-fallback"), {
    segmentsDirs: bufferDirs,
    courtCameras: [1, 2],
    workDir: path.join(dir, "jobs", "smoke-watermark-fallback"),
    settings,
    watermark,
    encoder: broken,
    log: createLogger("game"),
  });
  if (fallback.status !== "done" || fallback.watermarked !== false)
    fail(`a failed encode was not copied instead: ${JSON.stringify(fallback)}`);
  const source = (await loadTimeline(bufferDirs[0]))[0].path;
  const [got, want] = await Promise.all([streamParams(fallback.videoPath), streamParams(source)]);
  if (got.join("|") !== want.join("|")) fail("the fallback was re-encoded instead of copied");
  console.log(`fallback with ${broken}: copied (${fallback.sizeBytes} bytes), watermarked false\n`);
  return { made, seconds };
}

/** One camera of the smoke court, fed in real time from its fake camera file. */
const smokeRecorder = ({ bufferDir, file, settings, camera = 1 }) =>
  new CourtRecorder({
    court: {
      courtId: "court-smoke",
      name: "Smoke court",
      camera,
      cameraRtspUrl: `rtsp://smoke:secret@127.0.0.1/stream${camera}`,
    },
    dir: bufferDir,
    settings,
    ffmpegMajor: 99,
    log: createLogger(camera === 2 ? "recorder-cam2" : "recorder"),
    // camera 1 jumps like a Tapo with sound (BUG-053)
    spawnImpl: pipedSpawn(file, { jumps: camera === 1 }),
  });

async function main() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dyna-cam-smoke-"));
  const settings = {
    segmentSeconds: 2,
    bufferSeconds: 180,
    recordAudio: true,
    ffmpegPath: FFMPEG,
    ffprobePath: FFPROBE,
    vaapiDevice: "/dev/dri/renderD128",
  };
  let recorder;
  let recorder2;
  try {
    log.info(`working in ${dir}`);
    const { file, file2, logo } = await makeCamera(dir);
    const encoder = await detectEncoder({
      ffmpegPath: FFMPEG,
      preferred: option("--encoder", "auto"),
      log,
    });
    log.info(`fake cameras ready (${SOURCE_SECONDS}s, pcm_alaw audio); clip encoder: ${encoder}`);

    const bufferDir = path.join(dir, "buffer", "court-smoke");
    const bufferDirs = [bufferDir, path.join(dir, "buffer", "court-smoke~cam2")];
    recorder = smokeRecorder({ bufferDir, file, settings });
    recorder2 = smokeRecorder({ bufferDir: bufferDirs[1], file: file2, settings, camera: 2 });
    const startedAt = Date.now();
    recorder.start();
    recorder2.start();
    const recorders = [recorder, recorder2];
    const liveView = livePhase({ bufferRoot: path.dirname(bufferDir), recorders, encoder }).then(
      () => null,
      (e) => e
    );

    // A player saves a replay 75 s into the recording: window = [15 s, 80 s]
    const entry = {
      clipId: "smoke-clip",
      courtId: "court-smoke",
      requestedAtMs: startedAt + 75_000,
      preSeconds: 60,
      postSeconds: 5,
    };
    let result;
    let lastStatus = "";
    while (!result || result.status === "wait") {
      await sleep(2000);
      await recorder.tick();
      await recorder2.tick();
      const status = recorder.status();
      if (status.status !== lastStatus)
        log.info(`recorder status: ${status.status} — ${status.message}`);
      lastStatus = status.status;
      if (Date.now() - startedAt > (SOURCE_SECONDS + 40) * 1000)
        fail("timed out waiting for the window");
      result = await makeClip(entry, {
        segmentsDirs: bufferDirs,
        courtKnown: true,
        workDir: path.join(dir, "jobs", "smoke-clip"),
        logoPath: logo,
        encoder,
        settings,
        log: createLogger("clip"),
      });
    }
    const cutStartedAfter = ((Date.now() - startedAt) / 1000).toFixed(1);
    const liveError = await liveView; // the finally block stops the recorder
    if (liveError) throw liveError;
    await recorder.stop();
    await recorder2.stop();
    if (result.status !== "done") fail(`clip not made: ${JSON.stringify(result)}`);

    const timeline = await loadTimeline(bufferDir, { ffprobePath: FFPROBE });
    const lengths = timeline.map((s) => (s.endMs - s.startMs) / 1000);
    log.info(
      `buffer: ${timeline.length} closed segments, ${timeline.filter((s) => s.exact).length} timed from segments.csv, ` +
        `lengths ${Math.min(...lengths).toFixed(2)}–${Math.max(...lengths).toFixed(2)}s; clip ready ${cutStartedAfter}s after recording started`
    );

    const info = await probeFile(FFPROBE, result.videoPath);
    const { stdout } = await runFfmpeg(FFPROBE, [
      "-v",
      "error",
      "-show_entries",
      "format=duration,size,bit_rate:stream=codec_name,codec_type,width,height,sample_rate,start_time,nb_frames,avg_frame_rate",
      "-of",
      "compact",
      result.videoPath,
    ]);
    console.log(`\nffprobe ${path.basename(result.videoPath)}:\n${stdout.trim()}`);
    const videoLine = stdout.split("\n").find((l) => l.includes("codec_type=video")) || "";
    const frames = Number(/nb_frames=(\d+)/.exec(videoLine)?.[1] || 0);
    const videoStart = Number(/start_time=([\d.]+)/.exec(videoLine)?.[1] || 0);
    const boxes = await topLevelBoxes(result.videoPath);
    console.log(`top-level boxes: ${boxes.join(" → ")}`);
    const video = info.streams.find((s) => s.type === "video");
    const audio = info.streams.find((s) => s.type === "audio");
    const thumb = result.thumbnailPath ? await fs.readFile(result.thumbnailPath) : null;
    console.log(
      `thumbnail: ${thumb ? `${thumb.length} bytes, magic ${thumb.subarray(0, 3).toString("hex")}` : "none"}\n`
    );

    check({ info, video, audio, boxes, frames, videoStart, thumb });
    if (recorder.lastStderr && !/^$/.test(recorder.lastStderr))
      log.info(`recorder's last stderr line: ${recorder.lastStderr}`);
    log.info(
      `clip OK — ${info.duration.toFixed(2)}s, ${result.cameras} cameras stacked ${video.width}x${video.height} with ${result.encoder}, AAC audio, faststart, JPEG thumbnail`
    );

    await cameraSetupPhase({ dir, bufferDir, settings });
    const games = { dir, bufferDirs, startedAt, settings, encoder, logo };
    const { cam1, cam2, marked } = await gamePhase(games);
    log.info(
      `SMOKE OK — clip ${info.duration.toFixed(2)}s; game videos copied: camera 1 ${cam1.info.duration.toFixed(2)}s ` +
        `(${cam1.made.sizeBytes} bytes), camera 2 ${cam2.info.duration.toFixed(2)}s (${cam2.made.sizeBytes} bytes), ` +
        `both uploaded through the resumable stand-in; watermarked with ${encoder} in ${marked.seconds.toFixed(1)}s`
    );
  } finally {
    await recorder?.stop();
    await recorder2?.stop();
    if (flag("--keep")) log.info(`kept ${dir}`);
    else await fs.rm(dir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err.stack || err.message);
  process.exit(1);
});
