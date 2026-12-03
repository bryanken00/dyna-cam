import fsp from "node:fs/promises";
import path from "node:path";
import { DEVICE_CAPABILITIES } from "./config.js";
import { probeVideo } from "./ffmpeg.js";
import { CLOCK_REFUSE_MS, clockCorrection, clockText } from "./clock.js";
import { clockOffset } from "./health.js";
import { courtCameras } from "./recorder.js";
import { backoffMs, readJson, sleep, writeJsonAtomic } from "./util.js";

const CLOCK_SKEW_WARN_MS = 2000;

/**
 * Keeps the box in step with the API: GET /config (courts → recorders, venue
 * logo → watermark) and POST /heartbeat (per-camera status).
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
    this.timers = new Map(); // loop label → its one pending timer
    this.abort = new AbortController();
  }

  /** Path of the current watermark image, or null (no logo / not downloaded). */
  get logoPath() {
    return this.logo.path;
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
      ...(system ? { system } : {}),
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
