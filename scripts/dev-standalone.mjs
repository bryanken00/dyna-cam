#!/usr/bin/env node
/**
 * CR-053 — `npm run dev` at the repo root: the standalone edition for development, on each
 * part's own git-ignored `.env.standalone` (main's `.env` files are left alone).
 *
 *   back/   npm run dev  (nodemon)        DOTENV_CONFIG_PATH=.env.standalone (dotenv/config)
 *   front/  npm run dev -- --mode standalone   (Vite loads .env + .env.standalone)
 *   edge/   npm run dev  (node --watch)   DOTENV_CONFIG_PATH=.env.standalone
 *
 * The box starts once the API answers on /health, so it doesn't log a burst of refused
 * connections. Pick parts with `npm run dev -- back front`. Ctrl+C stops everything.
 */

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENV_FILE = ".env.standalone";
const COLORS = { back: 33, front: 36, edge: 35, dev: 32 };

const PARTS = {
  back: { args: ["run", "dev"], env: { DOTENV_CONFIG_PATH: ENV_FILE }, deps: true },
  front: { args: ["run", "dev", "--", "--mode", "standalone"], env: {}, deps: true },
  edge: { args: ["run", "dev"], env: { DOTENV_CONFIG_PATH: ENV_FILE }, deps: false, after: "back" },
};

const tag = (name) => `\x1b[${COLORS[name] || 37}m${name.padEnd(5)}\x1b[0m │`;
const say = (msg) => console.log(`${tag("dev")} ${msg}`);

/** KEY=value lines of an .env file (no expansion), for the API's port. */
const readEnv = (file) =>
  Object.fromEntries(
    fs
      .readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((l) => l.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2].trim().replace(/^["']|["']$/g, "")])
  );

const wanted = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const names = wanted.length ? wanted : Object.keys(PARTS);
for (const name of names) {
  if (!PARTS[name]) {
    console.error(`Unknown part "${name}" — use: ${Object.keys(PARTS).join(", ")}`);
    process.exit(1);
  }
}

// Each part needs its .env.standalone (and installed packages) before anything starts
const problems = [];
for (const name of names) {
  const dir = path.join(ROOT, name);
  if (!fs.existsSync(path.join(dir, ENV_FILE))) {
    problems.push(`${name}/${ENV_FILE} is missing — cp ${name}/.env.example.standalone ${name}/${ENV_FILE} and fill it in`);
  }
  if (PARTS[name].deps && !fs.existsSync(path.join(dir, "node_modules"))) {
    problems.push(`${name}/node_modules is missing — run: cd ${name} && npm install`);
  }
}
if (problems.length) {
  for (const p of problems) console.error(`${tag("dev")} \x1b[31m${p}\x1b[0m`);
  process.exit(1);
}

const children = new Map();
let stopping = false;

function start(name) {
  const part = PARTS[name];
  const child = spawn(process.platform === "win32" ? "npm.cmd" : "npm", part.args, {
    cwd: path.join(ROOT, name),
    env: { ...process.env, ...part.env, FORCE_COLOR: "1" },
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32", // npm.cmd needs a shell on Windows
  });
  children.set(name, child);
  for (const stream of [child.stdout, child.stderr]) {
    readline.createInterface({ input: stream }).on("line", (line) => console.log(`${tag(name)} ${line}`));
  }
  child.on("exit", (code, signal) => {
    children.delete(name);
    if (!stopping) say(`${name} stopped (${signal || `exit ${code}`}) — the others keep running; Ctrl+C to quit`);
    if (children.size === 0) process.exit(code ?? 0);
  });
}

/** Wait until the API answers /health (any status: it's up), at most `ms`. */
async function waitForApi(ms = 90_000) {
  const env = readEnv(path.join(ROOT, "back", ENV_FILE));
  const url = `http://127.0.0.1:${env.PORT || 4021}/health`;
  const until = Date.now() + ms;
  while (Date.now() < until && !stopping) {
    try {
      await fetch(url, { signal: AbortSignal.timeout(2000) });
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  return false;
}

function stopAll() {
  if (stopping) return;
  stopping = true;
  say("stopping…");
  for (const child of children.values()) child.kill("SIGINT");
  setTimeout(() => {
    for (const child of children.values()) child.kill("SIGKILL");
    process.exit(0);
  }, 8000).unref();
}
process.on("SIGINT", stopAll);
process.on("SIGTERM", stopAll);

say(`standalone edition on ${ENV_FILE}: ${names.join(", ")}`);
for (const name of names.filter((n) => !PARTS[n].after || !names.includes(PARTS[n].after))) start(name);
const waiting = names.filter((n) => PARTS[n].after && names.includes(PARTS[n].after));
if (waiting.length) {
  say(`waiting for the API before starting ${waiting.join(", ")}…`);
  const up = await waitForApi();
  if (!stopping) {
    if (!up) say("the API didn't answer in 90 s — starting anyway");
    for (const name of waiting) start(name);
  }
}
