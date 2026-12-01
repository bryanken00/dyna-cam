// update-ip.mjs — keeps back\.env on the PC's current LAN IP (run: node --test installer/windows/test)
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

import { autoUpdateOff, isPrivateIp, rewriteIp, updateIp } from "../update-ip.mjs";

const ENV = [
  "PORT=4021",
  "APP_URL=http://192.168.0.100:4021",
  "FRONTEND_URL=http://192.168.0.100:4021",
  "ALLOWED_ORIGINS=http://192.168.0.100:4021,http://localhost:4021,http://127.0.0.1:4021",
  "GOOGLE_REDIRECT_URI=http://localhost:4021/api/v1/oauth/google/callback",
  "DB_HOST=127.0.0.1",
  "OTHER_URL=http://192.168.0.100:9000",
  "",
].join("\r\n");

const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const tempEnv = (text) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dgs-ip-"));
  dirs.push(dir);
  const file = path.join(dir, ".env");
  fs.writeFileSync(file, text);
  return file;
};

describe("update-ip.mjs", () => {
  it("moves the three address settings to the new IP and nothing else", () => {
    const { text, changed } = rewriteIp(ENV, "192.168.2.175");
    assert.deepEqual(changed, ["APP_URL", "FRONTEND_URL", "ALLOWED_ORIGINS"]);
    assert.match(text, /^APP_URL=http:\/\/192\.168\.2\.175:4021\r$/m);
    assert.match(text, /^FRONTEND_URL=http:\/\/192\.168\.2\.175:4021\r$/m);
    assert.match(
      text,
      /^ALLOWED_ORIGINS=http:\/\/192\.168\.2\.175:4021,http:\/\/localhost:4021,http:\/\/127\.0\.0\.1:4021\r$/m
    );
    // localhost, the DB host and settings outside the list stay
    assert.match(text, /^GOOGLE_REDIRECT_URI=http:\/\/localhost:4021\//m);
    assert.match(text, /^DB_HOST=127\.0\.0\.1\r$/m);
    assert.match(text, /^OTHER_URL=http:\/\/192\.168\.0\.100:9000\r$/m);
    assert.equal(text.split("\r\n").length, ENV.split("\r\n").length, "line endings kept");
  });

  it("changes nothing when the IP is already right", () => {
    const once = rewriteIp(ENV, "192.168.2.175").text;
    const again = rewriteIp(once, "192.168.2.175");
    assert.deepEqual(again.changed, []);
    assert.equal(again.text, once);
  });

  it("leaves public addresses and names alone", () => {
    const text = "APP_URL=https://8.8.8.8\nFRONTEND_URL=https://dgsports.example.com\n";
    assert.deepEqual(rewriteIp(text, "10.0.0.5").changed, []);
  });

  it("knows private LAN IPv4s", () => {
    for (const ip of ["10.1.2.3", "172.16.0.1", "172.31.255.1", "192.168.1.50"]) assert.ok(isPrivateIp(ip), ip);
    for (const ip of ["8.8.8.8", "172.32.0.1", "127.0.0.1", "", "localhost"]) assert.ok(!isPrivateIp(ip), ip);
  });

  it("AUTO_UPDATE_IP=false turns it off", () => {
    assert.ok(autoUpdateOff("A=1\nAUTO_UPDATE_IP=false\n"));
    assert.ok(autoUpdateOff('AUTO_UPDATE_IP="off"'));
    assert.ok(!autoUpdateOff("AUTO_UPDATE_IP=true"));
    assert.ok(!autoUpdateOff("A=1"));
    const file = tempEnv(`${ENV}AUTO_UPDATE_IP=false\r\n`);
    const result = updateIp({ envFile: file, ip: "192.168.2.175" });
    assert.equal(result.skipped, "AUTO_UPDATE_IP=false");
    assert.match(fs.readFileSync(file, "utf8"), /APP_URL=http:\/\/192\.168\.0\.100:4021/);
  });

  it("writes the file only when something changed; offline changes nothing", () => {
    const file = tempEnv(ENV);
    assert.deepEqual(updateIp({ envFile: file, ip: "192.168.2.175" }).changed.length, 3);
    assert.match(fs.readFileSync(file, "utf8"), /APP_URL=http:\/\/192\.168\.2\.175:4021/);
    const offline = updateIp({ envFile: file, ip: "" });
    assert.equal(offline.ok, false);
    assert.match(fs.readFileSync(file, "utf8"), /APP_URL=http:\/\/192\.168\.2\.175:4021/);
  });

  it("no back\\.env yet → skipped, nothing made", () => {
    const missing = path.join(os.tmpdir(), "dgs-ip-none", ".env");
    assert.equal(updateIp({ envFile: missing, ip: "192.168.2.175" }).ok, false);
    assert.ok(!fs.existsSync(missing));
  });
});
