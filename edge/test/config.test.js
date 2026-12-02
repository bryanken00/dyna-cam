import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  ConfigError,
  envFilePath,
  isThisMachine,
  leftoverWarnings,
  loadConfig,
  parseEnrollment,
  ROOT_DIR,
  USER_AGENT,
} from "../src/config.js";

const KEY = "k".repeat(40);
const base = { API_URL: "https://api.example.com/", ENROLL_KEY: KEY, VENUE_ID: "ven-1" };

/** A DATA_DIR with or without device.json (the box enrolled before). */
const dataDir = (enrolled) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edge-cfg-"));
  if (enrolled) fs.writeFileSync(path.join(dir, "device.json"), "{}");
  return dir;
};

describe("loadConfig", () => {
  it("fails fast without API_URL; DEVICE_TOKEN and PAIRING_CODE are only noticed, never used", () => {
    assert.throws(
      () => loadConfig({}),
      (err) => {
        assert.ok(err instanceof ConfigError);
        assert.match(err.message, /Missing API_URL/);
        assert.match(err.message, /ENROLL_KEY/);
        return true;
      }
    );
    const cfg = loadConfig(base);
    assert.equal(cfg.ignoredDeviceToken, false);
    assert.equal(cfg.ignoredPairingCode, false);
    assert.equal(cfg.deviceToken, undefined, "DEVICE_TOKEN is no longer read");
    assert.equal(cfg.pairingCode, undefined, "PAIRING_CODE is no longer read");
    const old = loadConfig({ ...base, DEVICE_TOKEN: "dcb_old", PAIRING_CODE: "123 456" });
    assert.equal(old.ignoredDeviceToken, true);
    assert.equal(old.ignoredPairingCode, true);
    assert.ok(!JSON.stringify(old).includes("dcb_old"), "the old token isn't kept");
    assert.ok(!JSON.stringify(old).includes("123 456"), "the old key isn't kept");
    const warnings = leftoverWarnings(old);
    assert.equal(warnings.length, 2);
    assert.match(warnings[0], /DEVICE_TOKEN in \.env is no longer used/);
    assert.match(warnings[1], /PAIRING_CODE in \.env is no longer used/);
    assert.ok(warnings.every((w) => !w.includes("dcb_old") && !w.includes("123 456")));
    assert.deepEqual(leftoverWarnings(cfg), []);
  });

  it("reads ENROLL_KEY, VENUE_ID and BOX_NAME (default the hostname, ≤ 100 chars)", () => {
    const cfg = loadConfig({ ...base, ENROLL_KEY: `  ${KEY} `, BOX_NAME: " Bry's Table " });
    assert.equal(cfg.enrollKey, KEY);
    assert.equal(cfg.venueId, "ven-1");
    assert.equal(cfg.boxName, "Bry's Table");
    const dir = dataDir(false);
    assert.equal(parseEnrollment(base, dir, { hostname: () => "n100-box" }).boxName, "n100-box");
    assert.equal(parseEnrollment({ ...base, BOX_NAME: "x".repeat(150) }, dir).boxName.length, 100);
  });

  it("needs an enroll key until the box has device.json; VENUE_ID is optional (CR-053)", () => {
    const fresh = dataDir(false);
    const done = dataDir(true);
    const noFile = path.join(fresh, "no-such.key");
    const env = { API_URL: "https://x.test", ENROLL_KEY_FILE: noFile };
    assert.throws(
      () => loadConfig({ ...env, DATA_DIR: fresh }),
      (err) => {
        assert.ok(err instanceof ConfigError);
        assert.match(err.message, /isn't enrolled and has no enroll key/);
        assert.match(err.message, /npm run db:setup/);
        assert.ok(err.message.includes(noFile), "names the key file it looked for");
        return true;
      }
    );
    const enrolled = loadConfig({ ...env, DATA_DIR: done });
    assert.equal(enrolled.enrollKey, null);
    assert.equal(enrolled.venueId, null);
    // A key without VENUE_ID: the API picks the company's only venue
    const noVenue = loadConfig({ ...env, DATA_DIR: fresh, ENROLL_KEY: KEY });
    assert.equal(noVenue.enrollKey, KEY);
    assert.equal(noVenue.enrollKeySource, "ENROLL_KEY");
    assert.equal(noVenue.venueId, null);
  });

  it("reads the key from the API's key file on this machine when ENROLL_KEY is empty (CR-053)", () => {
    const fresh = dataDir(false);
    const file = path.join(fresh, "box-enroll.key");
    fs.writeFileSync(file, `${KEY}\n`, { mode: 0o600 });
    const cfg = loadConfig({ API_URL: "https://x.test", DATA_DIR: fresh, ENROLL_KEY_FILE: file });
    assert.equal(cfg.enrollKey, KEY);
    assert.equal(cfg.enrollKeySource, file);
    assert.equal(cfg.venueId, null);
    // ENROLL_KEY wins over the file
    const other = "o".repeat(40);
    const own = loadConfig({ API_URL: "https://x.test", DATA_DIR: fresh, ENROLL_KEY_FILE: file, ENROLL_KEY: other });
    assert.equal(own.enrollKey, other);
    // Already enrolled: the file isn't needed (or read)
    assert.equal(
      loadConfig({ API_URL: "https://x.test", DATA_DIR: dataDir(true), ENROLL_KEY_FILE: file }).enrollKey,
      null
    );
    // A file with a short key: say so, without echoing it
    fs.writeFileSync(file, "short-key\n");
    assert.throws(
      () => loadConfig({ API_URL: "https://x.test", DATA_DIR: fresh, ENROLL_KEY_FILE: file }),
      (err) => {
        assert.match(err.message, /doesn't hold a usable enroll key/);
        assert.ok(!err.message.includes("short-key"));
        return true;
      }
    );
    // The default is back/.box-enroll-key next to edge/
    assert.equal(
      parseEnrollment({ ENROLL_KEY: KEY }, fresh).enrollKeySource,
      "ENROLL_KEY"
    );
    assert.ok(ROOT_DIR && path.resolve(ROOT_DIR, "../back/.box-enroll-key").endsWith(path.join("back", ".box-enroll-key")));
  });

  it("rejects a short ENROLL_KEY and a malformed VENUE_ID, without echoing the key", () => {
    const short = "s3cr3t-but-short";
    assert.throws(
      () => loadConfig({ ...base, ENROLL_KEY: short }),
      (err) => {
        assert.ok(err instanceof ConfigError);
        assert.match(err.message, /at least 32 characters/);
        // BUG-037: the company's key from the back office, not PLAN-002's shared key
        assert.match(err.message, /Box enroll key from the back office/);
        assert.ok(!err.message.includes("RECORDER_ENROLL_KEY"));
        assert.ok(!err.message.includes(short));
        return true;
      }
    );
    for (const bad of ["ven 1", "ven/1", "x".repeat(51), "vén"]) {
      assert.throws(() => loadConfig({ ...base, VENUE_ID: bad }), /VENUE_ID must be/, bad);
    }
  });

  it("keeps the live rewind inside the buffer (CR-014)", () => {
    assert.equal(loadConfig({ ...base, LIVE_DVR_SECONDS: "120" }).liveDvrSeconds, 120);
    assert.equal(
      loadConfig({ ...base, LIVE_DVR_SECONDS: "600", BUFFER_SECONDS: "180" }).liveDvrSeconds,
      150,
      "30 s inside BUFFER_SECONDS, so a listed segment is never pruned under a player"
    );
  });

  it("applies the defaults and strips the trailing slash", () => {
    const cfg = loadConfig(base);
    assert.equal(cfg.apiUrl, "https://api.example.com");
    assert.equal(cfg.segmentSeconds, 2);
    assert.equal(cfg.bufferSeconds, 180);
    assert.equal(cfg.liveDvrSeconds, 60, "CR-014: a minute of live rewind");
    assert.equal(cfg.encoder, "auto");
    assert.equal(cfg.heartbeatSeconds, 30);
    assert.equal(cfg.configRefreshSeconds, 60);
    assert.equal(cfg.recordAudio, true);
    assert.equal(cfg.dataDir, path.join(ROOT_DIR, "data"));
    assert.equal(cfg.maxStackedStreams, 2);
  });

  it("has no court-button listener any more; leftover BUTTON_* lines are only warned about (CR-044)", () => {
    const cfg = loadConfig(base);
    assert.equal(cfg.buttonPort, undefined);
    assert.equal(cfg.ignoredButtons, false);
    assert.deepEqual(leftoverWarnings(cfg), []);
    for (const name of ["BUTTON_PORT", "BUTTON_HOST", "BUTTON_KEY"]) {
      const old = loadConfig({ ...base, [name]: "" });
      assert.equal(old.ignoredButtons, true, name);
      assert.match(leftoverWarnings(old).join("\n"), /no longer used — court buttons/);
    }
  });

  it("only talks to the API over HTTPS — plain http only on this machine (CR-044)", () => {
    const interfaces = () => ({
      lo0: [{ address: "127.0.0.1", family: "IPv4", internal: true }],
      en0: [
        { address: "192.168.2.180", family: "IPv4", internal: false },
        { address: "fe80::1", family: "IPv6", internal: false },
      ],
    });
    const load = (url) => loadConfig({ ...base, API_URL: url }, { interfaces });
    for (const bad of ["http://api.example.com", "http://192.168.1.10:4021", "ftp://x"]) {
      assert.throws(
        () => load(bad),
        (err) => err instanceof ConfigError && /must start with https/.test(err.message),
        bad
      );
    }
    for (const ok of [
      "http://localhost:4021",
      "http://127.0.0.1:4021",
      "http://[::1]:4021",
      "http://192.168.2.180:4021",
      "http://[fe80::1]:4021",
      "https://api.example.com:1342",
    ]) {
      assert.equal(load(ok).apiUrl, ok, ok);
    }
    assert.equal(isThisMachine("192.168.2.180", interfaces), true);
    assert.equal(isThisMachine("192.168.2.181", interfaces), false);
  });

  it("refuses to start with HTTPS certificate checks turned off (CR-044)", () => {
    assert.throws(
      () => loadConfig({ ...base, NODE_TLS_REJECT_UNAUTHORIZED: "0" }),
      /NODE_TLS_REJECT_UNAUTHORIZED/
    );
    assert.equal(
      loadConfig({ ...base, NODE_TLS_REJECT_UNAUTHORIZED: "1" }).apiUrl,
      "https://api.example.com"
    );
  });

  it("rejects bad values", () => {
    assert.throws(() => loadConfig({ ...base, ENCODER: "nvenc" }), /ENCODER must be one of/);
    assert.throws(() => loadConfig({ ...base, BUFFER_SECONDS: "30" }), /BUFFER_SECONDS/);
    assert.throws(() => loadConfig({ ...base, API_URL: "ftp://x" }), /https/);
    assert.throws(() => loadConfig({ ...base, RECORD_AUDIO: "maybe" }), /RECORD_AUDIO/);
  });

  it("uses a User-Agent the API's bot filter lets through", () => {
    assert.match(USER_AGENT, /^DynaCamRecorder\/\d+\.\d+\.\d+$/);
    assert.doesNotMatch(USER_AGENT.toLowerCase(), /bot|crawler|spider|scraper/);
  });
});

describe("the settings file (CR-053)", () => {
  it("is edge/.env, or the file DOTENV_CONFIG_PATH names (relative to edge/)", () => {
    assert.equal(envFilePath({}), path.join(ROOT_DIR, ".env"));
    assert.equal(envFilePath({ DOTENV_CONFIG_PATH: " " }), path.join(ROOT_DIR, ".env"));
    assert.equal(envFilePath({ DOTENV_CONFIG_PATH: ".env.standalone" }), path.join(ROOT_DIR, ".env.standalone"));
    const abs = path.join(os.tmpdir(), "box.env");
    assert.equal(envFilePath({ DOTENV_CONFIG_PATH: abs }), abs);
  });
});
