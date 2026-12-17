import fsp from "node:fs/promises";
import path from "node:path";
import { DEVICE_CAPABILITIES } from "./config.js";
import { probeVideo } from "./ffmpeg.js";
import { CLOCK_REFUSE_MS, clockCorrection, clockText } from "./clock.js";
import { watermarkStatus } from "./game.js";
import { clockOffset } from "./health.js";
import { courtCameras } from "./recorder.js";
import { backoffMs, readJson, sleep, writeJsonAtomic } from "./util.js";

const CLOCK_SKEW_WARN_MS = 2000;

const WATERMARK_TEXT = {
  on: "on",
  off: "off",
  "no-logo": "on in DGSports, but the logo isn't usable here — videos go out without it",
  "no-encoder":
    "on in DGSports, but this box has no hardware video encoder — videos go out without it (WATERMARK_SOFTWARE=1 to use the CPU)",
};

/**
 * Keeps the box in step with the API: GET /config (courts → recorders, venue
 * logo → clip watermark, CR-065 `watermark` → DGSports' logo on game videos) and
 * POST /heartbeat (per-camera status).
 *
 * The last good config is cached in DATA_DIR/config.json (mode 600 — it holds
 * the camera passwords) so a box that reboots while the internet is down
 * still records.
 */
export class DeviceSync {
  constructor({
    api,
    recorders,
    settings,
    agentVersion,
    log,
    preview = null,
    live = null,
    streams = null,
    health = null,
    videos = null,
  }) {
    // CR-040: the game videos kept for Google Drive (videos.js), tidied with each fresh /config
    this.videos = videos;
    this.preview = preview;
    // CR-008: (clockOffsetMs) => the heartbeat's `system` field (health.js sampleHealth)
    this.health = health;
    // Server clock minus box clock from the last reply with serverTime; null until known
    this.clockOffsetMs = null;
    // Every live stream (restream.js): fed with /config courts and sessions, reported in the heartbeat
    this.streams = streams;
    // LAN live view (live.js): its address and signing key go in every heartbeat
    this.live = live;
    this.api = api;
    this.recorders = recorders;
    this.settings = settings;
    this.agentVersion = agentVersion;
    this.log = log;
    this.cacheFile = path.join(settings.dataDir, "config.json");
    this.logoDir = path.join(settings.dataDir, "logo");
    this.config = null;
    this.logo = { key: null, path: null };
    // CR-065: DGSports' watermark for game videos — null = off; else the options and
    // the downloaded logo (`path` null until it is usable). Kept in DATA_DIR/watermark/
    // so a box that restarts offline still adds it.
    this.watermarkDir = path.join(settings.dataDir, "watermark");
    this.watermark = null;
    // The box's game encoder (index.js sets it after detectEncoder)
    this.encoder = null;
    this.timers = new Map(); // loop label → its one pending timer
    this.abort = new AbortController();
  }

  /** Path of the current watermark image, or null (no logo / not downloaded). */
  get logoPath() {
    return this.logo.path;
  }

  /** CR-065: what makeGameFile gets: null (off) or { path, corner, widthPercent, opacity }. */
  get gameWatermark() {
    if (!this.watermark) return null;
    const { path: logoPath, corner, widthPercent, opacity } = this.watermark;
    return { path: logoPath, corner, widthPercent, opacity };
  }

  /** CR-065: the heartbeat's `system.watermark` ("on", "off", "no-logo", "no-encoder"). */
  get watermarkState() {
    return watermarkStatus({
      watermark: this.gameWatermark,
      encoder: this.encoder,
      allowSoftware: Boolean(this.settings.watermarkSoftware),
    });
  }

  courtKnown(courtId) {
    return Boolean(this.config?.courts?.some((c) => c.courtId === courtId));
  }

  /** The cameras /config lists for a court: [1], [1, 2], or [] (unknown court). */
  courtCameras(courtId) {
    const court = this.config?.courts?.find((c) => c.courtId === courtId);
    return court ? courtCameras(court).map((cam) => cam.camera) : [];
  }

  /** First config: from the API, else from the cache, else keep trying. */
  async init() {
    let lastError = null;
    try {
      await this.refresh();
      return;
    } catch (err) {
      lastError = err;
      this.log.warn("could not load config from the API", err);
    }
    const cached = await readJson(this.cacheFile, null);
    if (cached?.courts) {
      this.log.warn(`using the cached config from ${cached.savedAt} until the API is reachable`);
      await this.apply(cached, { fromCache: true });
      return;
    }
    for (let attempt = 1; !this.abort.signal.aborted; attempt += 1) {
      // CR-053: jittered, or the API's own Retry-After (429/503)
      const delay = lastError?.retryAfterMs
        ? Math.min(lastError.retryAfterMs, 600_000)
        : backoffMs(attempt, 5000, 60_000);
      this.log.warn(`no config yet — retrying in ${Math.round(delay / 1000)}s`);
      await sleep(delay, this.abort.signal);
      try {
        await this.refresh();
        return;
      } catch (err) {
        lastError = err;
        this.log.warn("config fetch failed", err);
      }
    }
  }

  async refresh() {
    const sentAt = Date.now();
    const config = await this.api.getConfig(this.abort.signal);
    const receivedAt = Date.now();
    this.checkClock(config.serverTime, sentAt, receivedAt);
    this.noteCompany(config.companySuspended === true);
    await this.apply(config);
    try {
      await this.videos?.reconcile(config.keepVideos, sentAt);
    } catch (err) {
      this.log.warn("could not tidy the kept game videos", err);
    }
    await writeJsonAtomic(this.cacheFile, {
      savedAt: new Date().toISOString(),
      device: config.device,
      venue: { ...config.venue, logoUrl: null },
      // CR-065: the options and which logo file, never the (signed, expiring) link
      watermark: this.watermark
        ? {
            key: this.watermark.key,
            corner: this.watermark.corner,
            widthPercent: this.watermark.widthPercent,
            opacity: this.watermark.opacity,
          }
        : null,
      courts: config.courts,
      // Without the players' stream addresses: they hold stream keys and are only
      // used while the API is reachable
      sessions: (config.sessions || []).map(({ stream: _stream, ...session }) => session),
      clip: config.clip,
    });
  }

  /**
   * CR-056: /config says whether the venue's company is suspended on DGSports. The
   * box keeps recording and finishes the games /config still lists; GET /jobs hands
   * out nothing new until it is active again. Logged once each way.
   */
  noteCompany(suspended) {
    if (Boolean(this.companySuspended) === suspended) return;
    const first = this.companySuspended === undefined;
    this.companySuspended = suspended;
    if (suspended) {
      this.log.warn(
        "the venue's company is suspended on DGSports — this box finishes its games and takes nothing new"
      );
    } else if (!first) {
      this.log.info("the venue's company is active on DGSports again");
    }
  }

  async apply(config, { fromCache = false } = {}) {
    const first = !this.config;
    this.config = config;
    if (first) {
      this.log.info(
        `${config.device?.name || "recorder box"} for ${config.venue?.name || "venue"}: ${config.courts.length} court(s) with a camera`
      );
    }
    this.recorders.setSessions(config.sessions || []);
    await this.recorders.sync(config.courts || []);
    // The venue's court streams run from a cached config too (as before); players' only live
    this.streams?.setCourts(config.courts || []);
    this.streams?.setSessions(fromCache ? [] : config.sessions || []);
    this.preview?.setWanted(fromCache ? [] : config.courts);
    if (!fromCache) await this.updateLogo(config.venue?.logoUrl ?? null);
    await this.updateWatermark(config.watermark ?? null, { fromCache });
  }

  /**
   * Games and clips are matched to the camera by wall clock. CR-053: the
   * offset kept here moves their windows onto the box's clock (clock.js) up to
   * 30 s; beyond that the box refuses to cut them until the clock is fixed.
   */
  checkClock(serverTime, sentAt, receivedAt) {
    const skew = clockOffset(serverTime, sentAt, receivedAt);
    if (skew === null) return;
    this.clockOffsetMs = skew;
    if (Math.abs(skew) <= CLOCK_SKEW_WARN_MS + (receivedAt - sentAt) / 2) return;
    const { status } = clockCorrection(skew);
    if (status === "refused") {
      this.log.error(
        `${clockText(skew)} — more than ${CLOCK_REFUSE_MS / 1000}s: games and saves are NOT cut until it is fixed. Check NTP (chronyc tracking).`
      );
    } else {
      this.log.warn(
        `${clockText(skew)} — game and clip windows are moved to match. Check NTP (chronyc tracking).`
      );
    }
  }

  /**
   * The signed logo link changes on every /config (it expires), so the file is
   * re-downloaded only when the underlying path changes. A file ffmpeg cannot
   * read is ignored rather than breaking every clip.
   */
  async updateLogo(logoUrl) {
    if (!logoUrl) {
      if (this.logo.path) this.log.info("venue has no logo — clips will have no watermark");
      this.logo = { key: null, path: null };
      return;
    }
    const key = new URL(logoUrl, "http://x").pathname;
    if (key === this.logo.key && this.logo.path) return;
    const ext = (path.extname(key) || ".img").toLowerCase();
    const dest = path.join(this.logoDir, `logo${ext}`);
    try {
      await fsp.rm(this.logoDir, { recursive: true, force: true });
      await this.api.downloadFile(logoUrl, dest);
      await probeVideo(this.settings.ffprobePath, dest);
      this.logo = { key, path: dest };
      this.log.info("venue logo downloaded for the watermark");
    } catch (err) {
      this.logo = { key: null, path: null };
      this.log.warn("could not use the venue logo — clips will have no watermark for now", err);
    }
  }

  /**
   * CR-065: DGSports' watermark from /config (`{ logoUrl, corner, widthPercent,
   * opacity }` or null). The logo is re-downloaded only when its path changes; a
   * file ffmpeg can't read leaves the watermark out ("no-logo") rather than
   * breaking every game. From the cache (no link): the logo already on disk.
   */
  async updateWatermark(watermark, { fromCache = false } = {}) {
    const before = this.watermarkState;
    try {
      if (!watermark) {
        if (this.watermark) await fsp.rm(this.watermarkDir, { recursive: true, force: true });
        this.watermark = null;
        return;
      }
      const options = {
        corner: watermark.corner,
        widthPercent: watermark.widthPercent,
        opacity: watermark.opacity,
      };
      const dest = path.join(this.watermarkDir, "logo.png");
      if (fromCache) {
        const usable = await fsp
          .access(dest)
          .then(() => true)
          .catch(() => false);
        this.watermark = { ...options, key: watermark.key ?? null, path: usable ? dest : null };
        return;
      }
      const key = new URL(watermark.logoUrl, "http://x").pathname;
      if (this.watermark?.key === key && this.watermark.path) {
        this.watermark = { ...this.watermark, ...options };
        return;
      }
      const temp = path.join(this.watermarkDir, "logo.download");
      try {
        await fsp.mkdir(this.watermarkDir, { recursive: true });
        await this.api.downloadFile(watermark.logoUrl, temp);
        await probeVideo(this.settings.ffprobePath, temp);
        await fsp.rename(temp, dest);
        this.watermark = { ...options, key, path: dest };
        this.log.info("DGSports watermark logo downloaded for game videos");
      } catch (err) {
        await fsp.rm(temp, { force: true });
        this.watermark = { ...options, key: null, path: null };
        this.log.warn(
          "could not use the watermark logo — game videos go out without it for now",
          err
        );
      }
    } finally {
      const after = this.watermarkState;
      if (after !== before)
        this.log.info(`game video watermark: ${WATERMARK_TEXT[after] || after}`);
    }
  }

  async heartbeat() {
    // CR-008: disk, memory, load, clock and upload backlog; a failed sample only
    // leaves the field out
    let system;
    if (this.health) {
      try {
        system = await this.health(this.clockOffsetMs);
      } catch (err) {
        this.log.warn("could not read the box's health", err);
      }
    }
    const sentAt = Date.now();
    const reply = await this.api.heartbeat({
      agentVersion: this.agentVersion,
      // What this box understands, e.g. whole-game files with resumable upload (CR-006)
      capabilities: [...DEVICE_CAPABILITIES],
      // One entry per camera (`camera: 1 | 2`); the venue's court stream status
      // (streamStatus/streamMessage) rides on camera 1's entry, as before
      cameras: this.recorders
        .statuses()
        .map((entry) =>
          (entry.camera ?? 1) === 1 && this.streams
            ? { ...entry, ...this.streams.courtStatus(entry.courtId) }
            : entry
        ),
      // { url, key } | null (off, port taken, or no LAN address)
      live: this.live?.info() ?? null,
      // [{ sessionId, status, message }] for each player stream due now; [] when none
      sessionStreams: this.streams?.statuses() ?? [],
      // CR-065: whether game videos get the watermark
      ...(system ? { system: { ...system, watermark: this.watermarkState } } : {}),
    });
    // The reply's serverTime keeps the clock offset fresh between /config calls
    const offset = clockOffset(reply?.serverTime, sentAt, Date.now());
    if (offset !== null) this.clockOffsetMs = offset;
    return reply;
  }

  /**
   * While a camera-setup page is open or a player's stream is due, config and
   * heartbeat run every 15 s so starts, stops and statuses show up fast.
   */
  interval(seconds) {
    const busy = this.preview?.active || this.streams?.recordingNow();
    return busy ? Math.min(seconds, 15) : seconds;
  }

  /**
   * One timer handle per loop, replaced on each run (BUG-040: pushing a new one
   * every run grew the list by thousands a day until pm2's memory limit
   * restarted the box).
   */
  startTimers() {
    const every = (seconds, label, fn) => {
      const run = async () => {
        try {
          await fn();
        } catch (err) {
          if (!this.abort.signal.aborted) this.log.warn(`${label} failed`, err);
        }
        if (!this.abort.signal.aborted) {
          this.timers.set(label, setTimeout(run, this.interval(seconds) * 1000));
        }
      };
      this.timers.set(
        label,
        setTimeout(run, label === "heartbeat" ? 2000 : this.interval(seconds) * 1000)
      );
    };
    every(this.settings.heartbeatSeconds, "heartbeat", () => this.heartbeat());
    every(this.settings.configRefreshSeconds, "config refresh", () => this.refresh());
  }

  stop() {
    this.abort.abort();
    for (const timer of this.timers.values()) clearTimeout(timer);
  }
}
