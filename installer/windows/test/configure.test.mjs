// PLAN-011 — the installer's configure step: .env files for a new install and an upgrade,
// secrets, the setup run, and that no secret reaches the installer's log.
// Run: node --test installer/windows/test

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  InputError,
  backValues,
  buildEnv,
  checkIp,
  configure,
  mailValues,
  needsSecret,
  parseEnv,
  renameProduct,
  safeOutput,
  setEnv,
} from "../configure.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
// CR-053: the installed edition is written from the .env.example.standalone templates
const BACK_EXAMPLE = fs.readFileSync(path.join(REPO, "back", ".env.example.standalone"), "utf8");
const EDGE_EXAMPLE = fs.readFileSync(path.join(REPO, "edge", ".env.example.standalone"), "utf8");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "dgs-installer-"));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const ANSWERS = {
  lanIp: "192.168.1.50",
  db: { host: "127.0.0.1", port: "3306", user: "dgsports", password: "Db-Pa55-word!", name: "dgsports" },
  companyName: "Court Kings",
  venueName: "",
  ownerEmail: "Owner@CourtKings.test",
  ownerPassword: "Court-Kings-Passw0rd",
  googleClientId: "",
  googleClientSecret: "",
};

/** An install folder with the real .env.examples and stand-in back\scripts. */
function fakeInstall({ setupFails = false } = {}) {
  const root = fs.mkdtempSync(path.join(TMP, "root-"));
  fs.mkdirSync(path.join(root, "back", "scripts"), { recursive: true });
  fs.mkdirSync(path.join(root, "edge"), { recursive: true });
  fs.writeFileSync(path.join(root, "back", ".env.example.standalone"), BACK_EXAMPLE);
  fs.writeFileSync(path.join(root, "edge", ".env.example.standalone"), EDGE_EXAMPLE);
  fs.writeFileSync(
    path.join(root, "back", "scripts", "generate-keys.js"),
    `import fs from "node:fs"; fs.mkdirSync("auth-keys", { recursive: true });
     fs.writeFileSync("auth-keys/private.pem", "k"); fs.writeFileSync("auth-keys/public.pem", "k");`
  );
  // Echoes what a careless script might print, to prove the log filter works
  fs.writeFileSync(
    path.join(root, "back", "scripts", "setup-database.js"),
    `import fs from "node:fs";
     const env = Object.fromEntries(fs.readFileSync(process.env.DOTENV_CONFIG_PATH || ".env", "utf8").split("\\n").filter((l) => l.includes("=") && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
     console.log("Applying migrations");
     console.log("db pass " + env.DB_PASS);
     console.log("owner " + env.OWNER_EMAIL + " / " + env.OWNER_PASSWORD);
     fs.writeFileSync("setup-ran", process.env.NODE_ENV);
     process.exit(${setupFails ? 1 : 0});`
  );
  fs.writeFileSync(path.join(root, "back", "package.json"), '{"type":"module"}');
  return root;
}

describe("configure.mjs (PLAN-011)", () => {
  it("parses and edits .env text, keeping comments and dropping duplicate keys", () => {
    const text = "# head\nA=1\nB=2\n# note\nA=3\n";
    assert.equal(parseEnv(text).get("A"), "3");
    const out = setEnv(text, { A: "x", C: "new\nline" });
    assert.match(out, /^# head\nA=x\nB=2\n# note\n\n# Added by the DiGiSports Cam installer\nC=new line\n$/);
  });

  it("checks the LAN address and the answers", () => {
    assert.equal(checkIp(" 192.168.1.50 "), "192.168.1.50");
    for (const bad of ["", "localhost", "192.168.1", "300.1.1.1", "0.0.0.0"]) {
      assert.throws(() => checkIp(bad), InputError, bad);
    }
    assert.throws(() => backValues({ ...ANSWERS, ownerPassword: "" }), /Owner's email or password/);
    assert.throws(() => backValues({ ...ANSWERS, db: { ...ANSWERS.db, name: "bad name;" } }), /database name/);
    const v = backValues(ANSWERS);
    assert.equal(v.APP_URL, "http://192.168.1.50:4021");
    assert.equal(v.WEB_DIST, "./web");
    assert.equal(v.NODE_ENV, "production");
    assert.equal(v.COOKIE_SECURE, "false");
    assert.equal(v.OWNER_EMAIL, "owner@courtkings.test");
    assert.match(v.ALLOWED_ORIGINS, /http:\/\/192\.168\.1\.50:4021/);
    assert.equal(v.GOOGLE_REDIRECT_URI, "http://localhost:4021/api/v1/oauth/google/callback");
  });

  it("new install: the example + answers, with real secrets", () => {
    const text = buildEnv({
      exampleText: BACK_EXAMPLE,
      existingText: null,
      values: backValues(ANSWERS),
      secrets: ["CSRF_SECRET", "UPLOAD_URL_SECRET"],
    });
    const env = parseEnv(text);
    assert.equal(env.get("DB_DATABASE"), "dgsports");
    assert.equal(env.get("PORT"), "4021");
    for (const key of ["CSRF_SECRET", "UPLOAD_URL_SECRET"]) {
      assert.equal(needsSecret(env.get(key)), false, key);
      assert.match(env.get(key), /^[0-9a-f]{64}$/);
    }
    assert.ok(text.includes("# Generate with:"), "the example's comments are kept");
  });

  it("upgrade: keeps every existing value, adds only what's missing, fixes placeholder secrets", () => {
    const existing = "PORT=5000\nDB_PASS=keep-me\nCSRF_SECRET=CHANGE_THIS_x\nUPLOAD_URL_SECRET=" + "a".repeat(64) + "\n";
    const text = buildEnv({
      exampleText: "PORT=4021\nDB_PASS=\nNEW_SETTING=1\nCSRF_SECRET=\nUPLOAD_URL_SECRET=\n",
      existingText: existing,
      values: { PORT: "9999" },
      upgradeDefaults: { WEB_DIST: "./web" },
      secrets: ["CSRF_SECRET", "UPLOAD_URL_SECRET"],
    });
    const env = parseEnv(text);
    assert.equal(env.get("PORT"), "5000");
    assert.equal(env.get("DB_PASS"), "keep-me");
    assert.equal(env.get("NEW_SETTING"), "1");
    assert.equal(env.get("WEB_DIST"), "./web");
    assert.match(env.get("CSRF_SECRET"), /^[0-9a-f]{64}$/);
    assert.equal(env.get("UPLOAD_URL_SECRET"), "a".repeat(64), "a real secret is never replaced");
  });

  it("upgrade: a required box setting left empty (or missing) gets the install's value", () => {
    const text = buildEnv({
      exampleText: "API_URL=https://api.example.com\nDATA_DIR=./data\nLIVE_HOST=\n",
      existingText: "API_URL=\nLIVE_HOST=\nOWN=keep\n",
      values: { API_URL: "http://127.0.0.1:4021", DATA_DIR: "./data", LIVE_HOST: "" },
      fillEmpty: ["API_URL", "DATA_DIR"],
    });
    const env = parseEnv(text);
    assert.equal(env.get("API_URL"), "http://127.0.0.1:4021", "empty → filled");
    assert.equal(env.get("DATA_DIR"), "./data", "missing → the install's value, not the example's");
    assert.equal(env.get("LIVE_HOST"), "", "not required → stays empty");
    assert.equal(env.get("OWN"), "keep");
    const kept = buildEnv({
      exampleText: "API_URL=https://api.example.com\n",
      existingText: "API_URL=http://10.0.0.9:4021\n",
      values: { API_URL: "http://127.0.0.1:4021" },
      fillEmpty: ["API_URL"],
    });
    assert.equal(parseEnv(kept).get("API_URL"), "http://10.0.0.9:4021", "a set value is never replaced");
  });

  it("email: the SendGrid key is optional; the sender is always DiGiSports Cam", () => {
    const FROM = "DiGiSports Cam <no-reply@dynamicglobalsoft.ph>";
    assert.deepEqual(mailValues({}), { SENDGRID_API_KEY: "", MAIL_FROM: FROM });
    assert.deepEqual(mailValues({ sendgridKey: " SG.abc " }), { SENDGRID_API_KEY: "SG.abc", MAIL_FROM: FROM });
    assert.equal(mailValues({ sendgridKey: "SG.abc", mailFrom: "x@y.ph" }).MAIL_FROM, FROM, "not changeable");
    assert.throws(() => mailValues({ sendgridKey: "abc" }), InputError);
    const env = backValues({ ...ANSWERS, sendgridKey: "SG.k" });
    assert.equal(env.SENDGRID_API_KEY, "SG.k");
    assert.equal(env.MAIL_FROM, FROM);
  });

  it("masks secrets in setup output", () => {
    assert.equal(safeOutput("ok\npass s3cret\n\ndone", ["s3cret", ""]), "ok\npass ***\ndone");
  });

  it("keeps the reason when a secret is a common word (DB_PASS=password)", () => {
    const out = safeOutput(
      "❌ Database setup failed: OWNER_PASSWORD refused: This password is too common.",
      ["password"]
    );
    assert.equal(out, "Database setup failed: OWNER_PASSWORD refused: This *** is too common.");
  });

  it("gives the installer plain ASCII", () => {
    assert.equal(safeOutput("Setting up… — done → ok"), "Setting up... - done -> ok");
  });

  it("a whole new install: both .env files, keys, setup, then no OWNER_PASSWORD in the file", () => {
    const root = fakeInstall();
    const logged = [];
    const result = configure({ root, answers: ANSWERS, log: (m) => logged.push(m) });
    assert.equal(result.upgrade, false);

    const back = parseEnv(fs.readFileSync(path.join(root, "back", ".env.standalone"), "utf8"));
    assert.equal(back.get("APP_URL"), "http://192.168.1.50:4021");
    assert.equal(back.get("DB_PASS"), "Db-Pa55-word!");
    assert.equal(back.get("OWNER_PASSWORD"), "", "removed once the Owner is made");
    assert.equal(back.get("OWNER_EMAIL"), "owner@courtkings.test");
    assert.ok(!needsSecret(back.get("DEVICE_SECRET_KEY")));

    const edge = parseEnv(fs.readFileSync(path.join(root, "edge", ".env.standalone"), "utf8"));
    assert.equal(edge.get("API_URL"), "http://127.0.0.1:4021");
    assert.equal(edge.get("ENROLL_KEY"), "");
    assert.equal(edge.get("VENUE_ID"), "");
    assert.equal(edge.get("FFMPEG_PATH"), path.join(root, "ffmpeg", "ffmpeg.exe"));

    assert.ok(fs.existsSync(path.join(root, "back", "auth-keys", "private.pem")));
    assert.equal(fs.readFileSync(path.join(root, "back", "setup-ran"), "utf8"), "production");
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(path.join(root, "back", ".env.standalone")).mode & 0o777, 0o600);
    }

    const log = logged.join("\n");
    assert.match(log, /Applying migrations/);
    for (const secret of [ANSWERS.db.password, ANSWERS.ownerPassword, back.get("CSRF_SECRET")]) {
      assert.ok(!log.includes(secret), "a secret reached the log");
    }
  });

  it("an upgrade puts the fixed email sender back", () => {
    const root = fakeInstall();
    configure({ root, answers: ANSWERS, log: () => {} });
    const file = path.join(root, "back", ".env.standalone");
    fs.writeFileSync(file, setEnv(fs.readFileSync(file, "utf8"), { MAIL_FROM: "Someone <x@y.ph>" }));
    configure({ root, answers: null, log: () => {} });
    assert.equal(parseEnv(fs.readFileSync(file, "utf8")).get("MAIL_FROM"), "DiGiSports Cam <no-reply@dynamicglobalsoft.ph>");
  });

  it("CR-063: an upgrade renames DGSports to DiGiSports Cam, but keeps a name the venue chose", () => {
    const old = "APP_NAME=DGSports\nALERT_DISCORD_USERNAME=\"DGSports\"\nOTHER=DGSports\n";
    const renamed = parseEnv(renameProduct(old));
    assert.equal(renamed.get("APP_NAME"), "DiGiSports Cam");
    assert.equal(renamed.get("ALERT_DISCORD_USERNAME"), "DiGiSports Cam");
    assert.equal(renamed.get("OTHER"), "DGSports", "only the product-name settings");
    const own = "APP_NAME=Smash Point Replays\n";
    assert.equal(renameProduct(own), own);

    const root = fakeInstall();
    configure({ root, answers: ANSWERS, log: () => {} });
    const file = path.join(root, "back", ".env.standalone");
    fs.writeFileSync(file, setEnv(fs.readFileSync(file, "utf8"), { APP_NAME: "DGSports" }));
    configure({ root, answers: null, log: () => {} });
    assert.equal(parseEnv(fs.readFileSync(file, "utf8")).get("APP_NAME"), "DiGiSports Cam");
  });

  it("an upgrade keeps the settings and needs no answers", () => {
    const root = fakeInstall();
    configure({ root, answers: ANSWERS, log: () => {} });
    const before = fs.readFileSync(path.join(root, "back", ".env.standalone"), "utf8");
    const again = configure({ root, answers: null, log: () => {} });
    assert.equal(again.upgrade, true);
    assert.equal(fs.readFileSync(path.join(root, "back", ".env.standalone"), "utf8"), before);
  });

  it("a failed database setup stops the install with a plain message, and nothing secret", () => {
    const root = fakeInstall({ setupFails: true });
    const logged = [];
    assert.throws(
      () => configure({ root, answers: ANSWERS, log: (m) => logged.push(m) }),
      (err) => err.code === "SETUP_FAILED" && /the reason is in the lines just above/.test(err.message)
    );
    assert.ok(!logged.join("\n").includes(ANSWERS.db.password));
    // The Owner wasn't made, so its password is still there for the next try
    const back = parseEnv(fs.readFileSync(path.join(root, "back", ".env.standalone"), "utf8"));
    assert.equal(back.get("OWNER_PASSWORD"), ANSWERS.ownerPassword);
  });

  it("a new install without answers is refused", () => {
    assert.throws(() => configure({ root: fakeInstall(), answers: null, log: () => {} }), InputError);
  });
});

describe("configure.mjs: installer hand-off (PLAN-011)", () => {
  it("reads the answers from DGS_* variables; none → an upgrade", async () => {
    const { answersFromEnv } = await import("../configure.mjs");
    assert.equal(answersFromEnv({}), null);
    const a = answersFromEnv({
      DGS_LAN_IP: "10.0.0.5",
      DGS_DB_HOST: "127.0.0.1",
      DGS_DB_USER: "u",
      DGS_DB_PASS: 'p"a\\ss',
      DGS_DB_NAME: "dgsports",
      DGS_OWNER_EMAIL: "o@x.test",
      DGS_OWNER_PASSWORD: "Owner-Passw0rd",
    });
    assert.equal(a.db.password, 'p"a\\ss', "quotes and backslashes arrive as typed");
    assert.equal(backValues(a).APP_URL, "http://10.0.0.5:4021");
  });

  it("detects the first private IPv4, skipping loopback, IPv6 and public addresses", async () => {
    const { detectLanIp } = await import("../configure.mjs");
    assert.equal(
      detectLanIp({
        lo: [{ family: "IPv4", internal: true, address: "127.0.0.1" }],
        wan: [{ family: "IPv4", internal: false, address: "8.8.8.8" }],
        v6: [{ family: "IPv6", internal: false, address: "fe80::1" }],
        lan: [{ family: "IPv4", internal: false, address: "172.20.1.9" }],
      }),
      "172.20.1.9"
    );
    assert.equal(detectLanIp({}), "");
  });
});

describe("configure.mjs: .env.standalone (CR-053)", () => {
  it("runs setup on .env.standalone and turns venue alerts on", () => {
    const root = fakeInstall();
    configure({ root, answers: ANSWERS, log: () => {} });
    assert.equal(fs.existsSync(path.join(root, "back", ".env")), false, "no plain .env is written");
    const back = parseEnv(fs.readFileSync(path.join(root, "back", ".env.standalone"), "utf8"));
    assert.equal(back.get("ALERTS_ENABLED"), "true");
    assert.equal(back.get("NODE_ENV"), "production");
    assert.equal(back.get("WEB_DIST"), "./web");
  });

  it("an install from before .env.standalone keeps its settings: .env is renamed", () => {
    const root = fakeInstall();
    configure({ root, answers: ANSWERS, log: () => {} });
    for (const part of ["back", "edge"]) {
      fs.renameSync(path.join(root, part, ".env.standalone"), path.join(root, part, ".env"));
    }
    const old = fs.readFileSync(path.join(root, "back", ".env"), "utf8");
    const logged = [];
    const again = configure({ root, answers: null, log: (m) => logged.push(m) });
    assert.equal(again.upgrade, true);
    for (const part of ["back", "edge"]) {
      assert.equal(fs.existsSync(path.join(root, part, ".env")), false, `${part}\\.env moved`);
      assert.ok(fs.existsSync(path.join(root, part, ".env.standalone")));
    }
    assert.equal(fs.readFileSync(path.join(root, "back", ".env.standalone"), "utf8"), old);
    assert.match(logged.join("\n"), /Moved back\\\.env to back\\\.env\.standalone/);
  });

  it("never replaces an existing .env.standalone with an old .env", async () => {
    const { migrateEnv } = await import("../configure.mjs");
    const dir = fs.mkdtempSync(path.join(TMP, "mig-"));
    fs.writeFileSync(path.join(dir, ".env"), "OLD=1\n");
    fs.writeFileSync(path.join(dir, ".env.standalone"), "NEW=1\n");
    assert.equal(migrateEnv(dir), false);
    assert.equal(fs.readFileSync(path.join(dir, ".env.standalone"), "utf8"), "NEW=1\n");
    assert.equal(migrateEnv(fs.mkdtempSync(path.join(TMP, "none-"))), false);
  });
});
