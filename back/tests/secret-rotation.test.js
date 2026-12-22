// CR-054 — rotating DEVICE_SECRET_KEY (key ids on stored secrets, the re-encrypt
// script) and the start-up guard against development mode on a public address.

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";

import { loadTestEnv, startTestApp } from "./helpers/testApp.js";

loadTestEnv(); // NODE_ENV=test before the secret box is first imported

const OLD = "old-key-0123456789abcdef0123456789abcdef";
const NEW = "new-key-fedcba9876543210fedcba9876543210";

/** A value as the API wrote it before CR-054: `v1:<iv>:<tag>:<ciphertext>`, no key id. */
const encryptV1 = (secret, plaintext) => {
  const key = crypto.createHash("sha256").update(secret).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), ciphertext]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(":");
};

describe("secret box key rotation (CR-054)", () => {
  let createSecretBox;
  before(async () => {
    ({ createSecretBox } = await import("../server/src/utils/crypto/secretBox.js"));
  });

  it("writes v2 with the current key's id and reads it back", () => {
    const box = createSecretBox({ current: NEW });
    const stored = box.encrypt("rtsp://admin:pw@192.168.1.50/stream1");
    const [prefix, keyId] = stored.split(":");
    assert.equal(prefix, "v2");
    assert.equal(keyId, box.keyId);
    assert.match(keyId, /^[0-9a-f]{8}$/);
    assert.ok(!stored.includes(NEW));
    assert.equal(box.decrypt(stored), "rtsp://admin:pw@192.168.1.50/stream1");
    assert.equal(box.needsReencrypt(stored), false);
    assert.equal(box.encrypt(""), null);
    assert.equal(box.decrypt(null), null);
  });

  it("reads values written before CR-054 (v1) with the current key", () => {
    const box = createSecretBox({ current: OLD });
    const stored = encryptV1(OLD, "xnd_secret");
    assert.equal(box.decrypt(stored), "xnd_secret");
    assert.equal(box.needsReencrypt(stored), true);
  });

  it("after a rotation reads the old key's v1 and v2 values through the previous key", () => {
    const before = createSecretBox({ current: OLD });
    const v1 = encryptV1(OLD, "camera-1");
    const v2 = before.encrypt("camera-2");

    const rotated = createSecretBox({ current: NEW, previous: OLD });
    assert.notEqual(rotated.keyId, before.keyId);
    assert.equal(rotated.decrypt(v1), "camera-1");
    assert.equal(rotated.decrypt(v2), "camera-2");
    assert.equal(rotated.needsReencrypt(v2), true);
    const fresh = rotated.encrypt("camera-2");
    assert.equal(rotated.needsReencrypt(fresh), false);

    // Once the previous key is removed, only re-encrypted values are readable
    const after = createSecretBox({ current: NEW });
    assert.equal(after.decrypt(fresh), "camera-2");
    assert.equal(after.decrypt(v1), null);
    assert.equal(after.decrypt(v2), null);
  });

  it("a wrong key or a tampered value reads as null, never as garbage", () => {
    const stored = createSecretBox({ current: OLD }).encrypt("secret");
    assert.equal(createSecretBox({ current: NEW }).decrypt(stored), null);
    const parts = stored.split(":");
    parts[4] = Buffer.from("tampered").toString("base64url");
    assert.equal(createSecretBox({ current: OLD }).decrypt(parts.join(":")), null);
    assert.equal(createSecretBox({ current: OLD }).decrypt("v2:deadbeef:a:b:c"), null);
    assert.equal(createSecretBox({ current: OLD }).decrypt("garbage"), null);
  });
});

describe("start-up guard (CR-054 / BUG-041)", () => {
  let productionModeProblem;
  before(async () => {
    ({ productionModeProblem } = await import("../server/src/utils/startupGuard.js"));
  });

  it("refuses development mode on an https APP_URL", () => {
    const problem = productionModeProblem({
      APP_URL: "https://dgsports.ph",
      NODE_ENV: "development",
    });
    assert.match(problem, /NODE_ENV=production/);
    assert.match(productionModeProblem({ APP_URL: "HTTPS://dgsports.ph" }), /NODE_ENV/);
  });

  it("lets production, local http, and an explicit ALLOW_NON_PRODUCTION=1 through", () => {
    assert.equal(
      productionModeProblem({ APP_URL: "https://dgsports.ph", NODE_ENV: "production" }),
      null
    );
    assert.equal(
      productionModeProblem({ APP_URL: "http://localhost:4020", NODE_ENV: "development" }),
      null
    );
    assert.equal(
      productionModeProblem({
        APP_URL: "https://dev.dgsports.ph",
        NODE_ENV: "development",
        ALLOW_NON_PRODUCTION: "1",
      }),
      null
    );
    assert.equal(productionModeProblem({ NODE_ENV: "test" }), null);
  });
});

describe("re-encrypt script (CR-054)", () => {
  let ctx;
  let createSecretBox;
  let reencryptSecrets;
  let companyId;

  before(async () => {
    ctx = await startTestApp();
    ({ createSecretBox } = await import("../server/src/utils/crypto/secretBox.js"));
    ({ reencryptSecrets } = await import("../server/src/utils/crypto/reencrypt.js"));
    const [[company]] = await ctx.sql.query(`SELECT companyId FROM companies LIMIT 1`);
    companyId = company.companyId;
  });

  after(() => ctx?.stop());

  it("moves every value to the current key, leaves unreadable ones, and is safe to re-run", async () => {
    const oldBox = createSecretBox({ current: OLD });
    await ctx.sql.query(
      `UPDATE companies SET xenditSecretKeyEnc = ?, xenditCallbackTokenEnc = ?,
         tlpeAuthorizationEnc = ?, tlpeSecretEnc = ?, billerooTokenEnc = ? WHERE companyId = ?`,
      [
        encryptV1(OLD, "xnd_development_abc"),
        oldBox.encrypt("callback-token"),
        oldBox.encrypt("tlpe-authorization"),
        oldBox.encrypt("tlpe-secret"),
        oldBox.encrypt("billeroo-token"),
        companyId,
      ]
    );
    const [[device]] = await ctx.sql.query(`SELECT COUNT(*) AS n FROM devices`);
    assert.equal(device.n, 0, "no boxes in a fresh database");

    const rotated = createSecretBox({ current: NEW, previous: OLD });
    const dry = await reencryptSecrets(ctx.sql, { box: rotated, dryRun: true });
    const dryRow = dry.find((row) => row.column === "xenditSecretKeyEnc");
    assert.equal(dryRow.reencrypted, 1);
    const [[untouched]] = await ctx.sql.query(
      `SELECT xenditSecretKeyEnc FROM companies WHERE companyId = ?`,
      [companyId]
    );
    assert.match(untouched.xenditSecretKeyEnc, /^v1:/, "a dry run writes nothing");

    const report = await reencryptSecrets(ctx.sql, { box: rotated });
    // PLAN-012: TLPE's and Billeroo's keys move too
    const companyColumns = [
      "xenditSecretKeyEnc",
      "xenditCallbackTokenEnc",
      "tlpeAuthorizationEnc",
      "tlpeSecretEnc",
      "billerooTokenEnc",
    ];
    for (const column of companyColumns) {
      const row = report.find((entry) => entry.column === column);
      assert.equal(row.reencrypted, 1, column);
      assert.equal(row.unreadable, 0, column);
    }

    const [[saved]] = await ctx.sql.query(
      `SELECT xenditSecretKeyEnc, xenditCallbackTokenEnc FROM companies WHERE companyId = ?`,
      [companyId]
    );
    const newOnly = createSecretBox({ current: NEW });
    assert.equal(newOnly.decrypt(saved.xenditSecretKeyEnc), "xnd_development_abc");
    assert.equal(newOnly.decrypt(saved.xenditCallbackTokenEnc), "callback-token");
    const [[tlpe]] = await ctx.sql.query(
      `SELECT tlpeAuthorizationEnc, tlpeSecretEnc, billerooTokenEnc FROM companies WHERE companyId = ?`,
      [companyId]
    );
    assert.equal(newOnly.decrypt(tlpe.tlpeAuthorizationEnc), "tlpe-authorization");
    assert.equal(newOnly.decrypt(tlpe.tlpeSecretEnc), "tlpe-secret");
    assert.equal(newOnly.decrypt(tlpe.billerooTokenEnc), "billeroo-token");

    const again = await reencryptSecrets(ctx.sql, { box: rotated });
    assert.equal(
      again.reduce((sum, row) => sum + row.reencrypted, 0),
      0,
      "a second run changes nothing"
    );
    assert.equal(again.find((row) => row.column === "xenditSecretKeyEnc").current, 1);

    // A value no key can read is counted and left as it is
    const foreign = createSecretBox({ current: "some-other-key-0123456789abcdef0123" }).encrypt(
      "lost"
    );
    await ctx.sql.query(`UPDATE companies SET xenditSecretKeyEnc = ? WHERE companyId = ?`, [
      foreign,
      companyId,
    ]);
    const lost = await reencryptSecrets(ctx.sql, { box: rotated });
    assert.equal(lost.find((row) => row.column === "xenditSecretKeyEnc").unreadable, 1);
    const [[kept]] = await ctx.sql.query(
      `SELECT xenditSecretKeyEnc FROM companies WHERE companyId = ?`,
      [companyId]
    );
    assert.equal(kept.xenditSecretKeyEnc, foreign);
  });

  it("CR-066: moves DGSports' payment keys in platform_settings, and leaves its plain settings alone", async () => {
    const oldBox = createSecretBox({ current: OLD });
    const now = "2026-12-22 10:00:00";
    for (const [settingKey, value] of [
      ["paymentXenditSecretKeyEnc", oldBox.encrypt("xnd_development_dgsports")],
      ["paymentTlpeSecretEnc", oldBox.encrypt("tlpe-dgsports-secret")],
      ["paymentXenditMode", "test"],
      ["watermarkCorner", "BR"],
    ]) {
      await ctx.sql.query(
        `INSERT INTO platform_settings (settingKey, value, dateCreated, dateUpdated) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE value = VALUES(value)`,
        [settingKey, value, now, now]
      );
    }
    const rotated = createSecretBox({ current: NEW, previous: OLD });
    const report = await reencryptSecrets(ctx.sql, { box: rotated });
    const row = report.find((entry) => entry.table === "platform_settings");
    assert.equal(row.reencrypted, 2);
    assert.equal(row.unreadable, 0, "plain settings aren't read as secrets");

    const [settings] = await ctx.sql.query(`SELECT settingKey, value FROM platform_settings`);
    const value = Object.fromEntries(settings.map((s) => [s.settingKey, s.value]));
    const newOnly = createSecretBox({ current: NEW });
    assert.equal(newOnly.decrypt(value.paymentXenditSecretKeyEnc), "xnd_development_dgsports");
    assert.equal(newOnly.decrypt(value.paymentTlpeSecretEnc), "tlpe-dgsports-secret");
    assert.equal(value.paymentXenditMode, "test");
    assert.equal(value.watermarkCorner, "BR");
  });

  it("lists a real column for every table it re-encrypts", async () => {
    const { ENCRYPTED_COLUMNS } = await import("../server/src/utils/crypto/reencrypt.js");
    for (const { table, id, columns } of ENCRYPTED_COLUMNS) {
      const [rows] = await ctx.sql.query(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [table]
      );
      const names = new Set(rows.map((row) => row.COLUMN_NAME));
      for (const column of [id, ...columns]) {
        assert.ok(names.has(column), `${table}.${column}`);
      }
    }
  });
});
