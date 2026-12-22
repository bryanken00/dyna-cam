import fsp from "node:fs/promises";
import path from "node:path";
import { DEVICE_CAPABILITIES } from "./config.js";
import { probeVideo } from "./ffmpeg.js";
import { MAX_WATERMARK_LOGOS, watermarkStatus } from "./game.js";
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
    this.timers = [];
    this.abort = new AbortController();
  }

  /** Path of the current watermark image, or null (no logo / not downloaded). */
  get logoPath() {
    return this.logo.path;
  }

  /** CR-065: what makeGameFile gets: null (off) or { path, corner, widthPercent, opacity }. */
  get gameWatermark() {
    if (!this.watermark) return null;
    // CR-066: one or two logos, each in its own corner
    return {
      logos: this.watermark.logos.map(({ path: logoPath, corner, widthPercent, opacity }) => ({
        path: logoPath,
        corner,
        widthPercent,
        opacity,
      })),
    };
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
    try {
      await this.refresh();
      return;
    } catch (err) {
      this.log.warn("could not load config from the API", err);
    }
    const cached = await readJson(this.cacheFile, null);
    if (cached?.courts) {
      this.log.warn(`using the cached config from ${cached.savedAt} until the API is reachable`);
      await this.apply(cached, { fromCache: true });
      return;
    }
    for (let attempt = 1; !this.abort.signal.aborted; attempt += 1) {
      const delay = backoffMs(attempt, 5000, 60_000);
      this.log.warn(`no config yet — retrying in ${Math.round(delay / 1000)}s`);
      await sleep(delay, this.abort.signal);
      try {
        await this.refresh();
        return;
      } catch (err) {
        this.log.warn("config fetch failed", err);
      }
    }
  }

  async refresh() {
    const sentAt = Date.now();
    const config = await this.api.getConfig(this.abort.signal);
    const receivedAt = Date.now();
    this.checkClock(config.serverTime, sentAt, receivedAt);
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
            logos: this.watermark.logos.map(({ key, corner, widthPercent, opacity }) => ({
              key,
              corner,
              widthPercent,
              opacity,
            })),
          }
        : null,
      courts: config.courts,
      // Without the players' stream addresses: they hold stream keys and are only
      // used while the API is reachable
      sessions: (config.sessions || []).map(({ stream: _stream, ...session }) => session),
      clip: config.clip,
    });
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

  /** Clips are matched to the camera by wall clock — a drifting box cuts the wrong moment. */
  checkClock(serverTime, sentAt, receivedAt) {
    const skew = clockOffset(serverTime, sentAt, receivedAt);
    if (skew === null) return;
    this.clockOffsetMs = skew;
    if (Math.abs(skew) > CLOCK_SKEW_WARN_MS + (receivedAt - sentAt) / 2) {
      this.log.warn(
        `box clock is ${(skew / 1000).toFixed(1)}s ${skew > 0 ? "behind" : "ahead of"} the server — clips will be cut at the wrong moment. Check NTP (chronyc tracking).`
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
   * opacity }` or null; CR-066: + `logos`, up to two of those, each in its own
   * corner — an API from before sends only the one). Each logo is re-downloaded
   * only when its path changes; a file ffmpeg can't read leaves that logo out
   * (none usable: "no-logo") rather than breaking every game. From the cache (no
   * link): the logos already on disk.
   */
  async updateWatermark(watermark, { fromCache = false } = {}) {
    const before = this.watermarkState;
    try {
      if (!watermark) {
        if (this.watermark) await fsp.rm(this.watermarkDir, { recursive: true, force: true });
        this.watermark = null;
        return;
      }
      const wanted = (
        Array.isArray(watermark.logos) && watermark.logos.length ? watermark.logos : [watermark]
      ).slice(0, MAX_WATERMARK_LOGOS);
      const logos = [];
      for (const [i, logo] of wanted.entries()) {
        logos.push(await this.watermarkLogo(i, logo, { fromCache }));
      }
      // A second logo taken away: its file goes too
      for (let i = logos.length; i < MAX_WATERMARK_LOGOS; i += 1) {
        await fsp.rm(this.watermarkFile(i), { force: true });
      }
      this.watermark = { logos };
    } finally {
      const after = this.watermarkState;
      if (after !== before)
        this.log.info(`game video watermark: ${WATERMARK_TEXT[after] || after}`);
    }
  }

  /** CR-066: where logo `i` is kept (the first keeps CR-065's logo.png). */
  watermarkFile(i) {
    return path.join(this.watermarkDir, i === 0 ? "logo.png" : `logo-${i + 1}.png`);
  }

  /** One logo of the watermark: its options, and its file once usable (else `path` null). */
  async watermarkLogo(i, logo, { fromCache }) {
    const options = {
      corner: logo.corner,
      widthPercent: logo.widthPercent,
      opacity: logo.opacity,
    };
    const dest = this.watermarkFile(i);
    if (fromCache) {
      const usable = await fsp
        .access(dest)
        .then(() => true)
        .catch(() => false);
      return { ...options, key: logo.key ?? null, path: usable ? dest : null };
    }
    const key = new URL(logo.logoUrl, "http://x").pathname;
    const current = this.watermark?.logos?.[i];
    if (current?.key === key && current.path) return { ...current, ...options };
    const temp = path.join(this.watermarkDir, `logo-${i + 1}.download`);
    try {
      await fsp.mkdir(this.watermarkDir, { recursive: true });
      await this.api.downloadFile(logo.logoUrl, temp);
      await probeVideo(this.settings.ffprobePath, temp);
      await fsp.rename(temp, dest);
      this.log.info(`watermark logo ${i + 1} downloaded for game videos`);
      return { ...options, key, path: dest };
    } catch (err) {
      await fsp.rm(temp, { force: true });
      this.log.warn(
        `could not use watermark logo ${i + 1} — game videos go out without it for now`,
        err
      );
      return { ...options, key: null, path: null };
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

  startTimers() {
    const every = (seconds, label, fn) => {
      const run = async () => {
        try {
          await fn();
        } catch (err) {
          if (!this.abort.signal.aborted) this.log.warn(`${label} failed`, err);
        }
        if (!this.abort.signal.aborted) {
          this.timers.push(setTimeout(run, this.interval(seconds) * 1000));
        }
      };
      this.timers.push(
        setTimeout(run, label === "heartbeat" ? 2000 : this.interval(seconds) * 1000)
      );
    };
    every(this.settings.heartbeatSeconds, "heartbeat", () => this.heartbeat());
    every(this.settings.configRefreshSeconds, "config refresh", () => this.refresh());
  }

  stop() {
    this.abort.abort();
    for (const timer of this.timers) clearTimeout(timer);
  }
}
