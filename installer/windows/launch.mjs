/**
 * Helper for DGSports.exe (launcher.nsi): is the website answering on this PC?
 *
 *   node tools\launch.mjs --check        exit 0 when http://127.0.0.1:4021 answers, else 1
 *   node tools\launch.mjs --wait [secs]  wait for it (default 90 s): exit 0 once it answers
 *   node tools\launch.mjs --url          print the Admin link to open: http://<LAN IP>:4021/admin
 *
 * Runs as the signed-in user (no administrator), so it can't read back\.env.standalone: the port is the
 * installer's fixed 4021 (configure.mjs API_PORT). The browser always gets the LAN IP — the
 * address phones and other PCs use, and the one APP_URL / the QR signs carry — never localhost;
 * 127.0.0.1 is only this script's own "is it up?" probe.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { currentLanIp } from "./update-ip.mjs";

export const SITE = "http://127.0.0.1:4021/";
export const PORT = 4021;

/** The Admin link for `ip`; localhost only when the PC has no LAN IP at all (offline). */
export const adminUrl = (ip) => `http://${ip || "localhost"}:${PORT}/admin`;

/** True when the API answers at all (any status below 500) within `timeoutMs`. */
export async function answers(url = SITE, timeoutMs = 2000) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: "manual" });
    return res.status < 500;
  } catch (_err) {
    return false;
  }
}

/** Poll until the site answers or `seconds` pass. */
export async function waitForSite({ url = SITE, seconds = 90, everyMs = 1000 } = {}) {
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    if (await answers(url)) return true;
    await new Promise((r) => setTimeout(r, everyMs));
  }
  return false;
}

async function main() {
  const [mode, secs] = process.argv.slice(2);
  if (mode === "--url") {
    console.log(adminUrl(currentLanIp()));
    return;
  }
  if (mode === "--wait") {
    process.exit((await waitForSite({ seconds: Number(secs) || 90 })) ? 0 : 1);
  }
  process.exit((await answers()) ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
