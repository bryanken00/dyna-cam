/**
 * Keeps back\.env.standalone pointing at this PC's current LAN IP — the installed twin of the repo's
 * update-ip.sh. The venue router can hand the PC a new address (a restart, a new router); the
 * Admin website and the players' pages then live at the new one.
 *
 *   node tools\update-ip.mjs                 check, update back\.env.standalone, print what changed
 *   node tools\update-ip.mjs 192.168.1.50    use this IP instead of detecting it
 *   node tools\update-ip.mjs --start         update, then run the API in this process
 *                                            (how the DGSports-API service starts — WinSW 2
 *                                            has no pre-start hook)
 *   node tools\update-ip.mjs --restart       update; if it changed, restart DGSports-API
 *                                            (the "DGSports IP check" task, every 5 minutes)
 *
 * Only APP_URL, FRONTEND_URL and ALLOWED_ORIGINS change, and in them only a private-IPv4 host:
 * localhost / 127.0.0.1 stay (the recorder's API_URL and Google's redirect URIs must), as do
 * public addresses and names. AUTO_UPDATE_IP=false in back\.env.standalone turns it off. It never stops
 * the API from starting: a problem is printed and the API starts as before. Values are never
 * printed — only which settings changed.
 *
 * ⚠️ Court QR codes printed before an IP change point at the old address. A DHCP reservation
 * for this PC in the venue router keeps the address (and the QRs) for good.
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ENV_NAME, detectLanIp } from "./configure.mjs";

/** The settings that carry the PC's LAN address. */
export const IP_KEYS = ["APP_URL", "FRONTEND_URL", "ALLOWED_ORIGINS"];

const PRIVATE = /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;
const URL_IP = /(https?:\/\/)(\d{1,3}(?:\.\d{1,3}){3})(?=[:/,"'\s]|$)/g;

export const isPrivateIp = (ip) => PRIVATE.test(String(ip || ""));

/** AUTO_UPDATE_IP=false (or 0 / no / off) in the file turns the updater off. */
export function autoUpdateOff(text) {
  const m = /^\s*AUTO_UPDATE_IP\s*=\s*["']?([^"'\r\n]*)/m.exec(String(text));
  return Boolean(m && /^(false|0|no|off)$/i.test(m[1].trim()));
}

/**
 * Point every private-IPv4 URL in IP_KEYS at `ip`. Line endings, quotes, comments and every
 * other setting are kept byte for byte. → { text, changed: [keys] }
 */
export function rewriteIp(text, ip) {
  const changed = new Set();
  const out = String(text)
    .split("\n")
    .map((raw) => {
      const cr = raw.endsWith("\r") ? "\r" : "";
      const line = cr ? raw.slice(0, -1) : raw;
      const m = /^(\s*([A-Za-z_][A-Za-z0-9_]*)\s*=)(.*)$/.exec(line);
      if (!m || !IP_KEYS.includes(m[2])) return raw;
      const value = m[3].replace(URL_IP, (all, scheme, host) => {
        if (host === ip || !isPrivateIp(host)) return all;
        changed.add(m[2]);
        return scheme + ip;
      });
      return value === m[3] ? raw : m[1] + value + cr;
    });
  return { text: out.join("\n"), changed: [...changed] };
}

/**
 * This PC's LAN IPv4: the adapter that is up and has a default gateway (Wi-Fi or Ethernet) —
 * not a VirtualBox / Hyper-V / VPN adapter — else the first private IPv4. "" when offline.
 */
export function currentLanIp() {
  if (process.platform === "win32") {
    const ps = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "(Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -ne $null -and " +
          "$_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1).IPv4Address.IPAddress",
      ],
      { encoding: "utf8", timeout: 15000, windowsHide: true }
    );
    const ip = String(ps.stdout || "").split(/\r?\n/)[0].trim();
    if (isPrivateIp(ip)) return ip;
  }
  return detectLanIp();
}

/**
 * Update back\.env.standalone for `ip` (detected when not given).
 * → { ok, ip, changed: [keys], skipped?: reason }
 */
export function updateIp({ envFile, ip = currentLanIp() }) {
  if (!fs.existsSync(envFile)) return { ok: false, ip, changed: [], skipped: `no back\\${ENV_NAME} yet` };
  const text = fs.readFileSync(envFile, "utf8");
  if (autoUpdateOff(text)) return { ok: true, ip, changed: [], skipped: "AUTO_UPDATE_IP=false" };
  if (!isPrivateIp(ip)) return { ok: false, ip, changed: [], skipped: "no LAN IP found (offline?)" };
  const next = rewriteIp(text, ip);
  if (next.changed.length) fs.writeFileSync(envFile, next.text);
  return { ok: true, ip, changed: next.changed };
}

const say = (msg) => console.log(`[update-ip] ${msg}`);

function report(result) {
  if (result.skipped) say(`skipped: ${result.skipped}`);
  else if (result.changed.length) say(`LAN IP is now ${result.ip} - updated ${result.changed.join(", ")}`);
  else say(`LAN IP ${result.ip} - nothing to change`);
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const backDir = path.join(root, "back");
  const envFile = path.join(backDir, ENV_NAME);
  const args = process.argv.slice(2);
  const given = args.find((a) => !a.startsWith("--"));
  const start = args.includes("--start");
  const restart = args.includes("--restart");

  let result = { ok: false, changed: [] };
  try {
    if (given && !isPrivateIp(given)) {
      say(`${given} is not a private LAN IPv4 (10.x, 172.16-31.x, 192.168.x)`);
      if (!start) process.exit(1);
    } else {
      result = updateIp({ envFile, ...(given ? { ip: given } : {}) });
      report(result);
    }
  } catch (err) {
    // Never keep the API from starting over this
    say(`failed: ${err.message}`);
  }

  if (start) {
    // The service's working directory is back\; dotenv reads back\.env.standalone (CR-053)
    process.chdir(backDir);
    process.env.DOTENV_CONFIG_PATH = ENV_NAME;
    await import(pathToFileURL(path.join(backDir, "server", "bin", "www.js")).href);
    return;
  }
  if (restart && result.changed.length) {
    const winsw = path.join(root, "services", "DGSports-API.exe");
    const run = spawnSync(winsw, ["restart"], { encoding: "utf8", windowsHide: true });
    say(run.status === 0 ? "restarted DGSports API" : `restarting DGSports API failed (${run.status})`);
  } else if (!start && !restart && result.changed.length) {
    say("Restart DGSports API (services.msc) so it reads the new address.");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
