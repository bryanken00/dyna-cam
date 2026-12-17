// CR-065 / PLAN-014 — DGSports' own watermark on game videos and saves. A super admin
// sets it in the back office; recorder boxes read it in /device/config and report in
// drive-session whether they burned it in; Admin → Sessions shows that per video.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import sharp from "sharp";

import { gameJobs, keepGame } from "./helpers/gameUpload.js";
import { PNG, startTestApp } from "./helpers/testApp.js";

const logoPng = (width, height = 80) =>
  sharp({
    create: { width, height, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0.5 } },
  })
    .png()
    .toBuffer();

describe("video watermark (CR-065)", () => {
  let ctx;
  let su;
  let admin;
  let venueId;
  let boxToken;

  const bo = (method, url, opts = {}) =>
    ctx.api(method, `/backoffice/settings${url}`, { token: su.token, ...opts });
  const box = (method, url, body) =>
    ctx.api(method, url, { headers: { Authorization: `Device ${boxToken}` }, body });
  const config = async () => (await box("GET", "/device/config")).data;
  const uploadLogo = (bytes, name = "logo.png", type = "image/png") =>
    bo("POST", "/watermark/logo", { form: [["logo", bytes, type, name]] });
  const settingRows = async () =>
    (await ctx.sql.query(`SELECT settingKey, value FROM platform_settings ORDER BY settingKey`))[0];

  const manila = async (minutes) => {
    const [[row]] = await ctx.sql.query(
      `SELECT DATE_FORMAT(DATE_ADD(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+08:00'),
               INTERVAL ? SECOND), '%Y-%m-%d %H:%i:%s') AS t`,
      [Math.round(minutes * 60)]
    );
    return row.t;
  };

  before(async () => {
    ctx = await startTestApp();
    su = await ctx.superAdmin();
    admin = await ctx.createStaff("Admin", { access: "write" });
    venueId = (await ctx.api("POST", "/admin/venues", { token: admin.token, body: { name: "Mark Courts" } }))
      .data.venueId;
    boxToken = (await ctx.pairBox(admin.token, venueId, "Box")).data.token;
  });
  after(() => ctx?.stop());

  it("starts off with defaults, and boxes get no watermark", async () => {
    const res = await bo("GET", "/watermark");
    assert.equal(res.status, 200);
    assert.deepEqual(res.data.watermark, {
      enabled: false,
      logoUrl: null,
      corner: "BR",
      widthPercent: 12,
      opacity: 85,
    });
    assert.equal((await config()).watermark, null);
  });

  it("refuses staff and player tokens", async () => {
    const staff = await ctx.api("GET", "/backoffice/settings/watermark", { token: admin.token });
    assert.equal(staff.status, 401);
    const put = await ctx.api("PUT", "/backoffice/settings/watermark", {
      token: admin.token,
      body: { enabled: false },
    });
    assert.equal(put.status, 401);
    assert.deepEqual(await settingRows(), []);
  });

  it("won't turn on without a logo", async () => {
    const res = await bo("PUT", "/watermark", { body: { enabled: true } });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, "WATERMARK_NO_LOGO");
    assert.deepEqual(await settingRows(), []);
  });

  it("refuses a logo that isn't a PNG or is too small", async () => {
    const jpeg = await sharp(await logoPng(300)).jpeg().toBuffer();
    assert.equal((await uploadLogo(jpeg, "logo.jpg", "image/jpeg")).status, 400);
    const tiny = await uploadLogo(PNG);
    assert.equal(tiny.status, 400);
    assert.match(tiny.body.message, /200 pixels/);
    assert.deepEqual(await settingRows(), []);
    const folder = path.join(process.cwd(), "public/uploads/admin/platform/watermark");
    const left = fs.existsSync(folder) ? fs.readdirSync(folder) : [];
    assert.deepEqual(left, [], "a refused logo isn't kept");
  });

  it("validates the options", async () => {
    for (const body of [{ corner: "MID" }, { widthPercent: 40 }, { opacity: 10 }, { other: 1 }]) {
      const res = await bo("PUT", "/watermark", { body });
      assert.equal(res.status, 400, JSON.stringify(body));
    }
  });

  it("uploads the logo, turns it on, and boxes get it signed in /device/config", async () => {
    const up = await uploadLogo(await logoPng(400));
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.match(up.data.watermark.logoUrl, /\/public\/uploads\/admin\/platform\/watermark\/[0-9a-f]{64}\.png\?expires=/);
    // Uploading alone doesn't turn it on
    assert.equal((await config()).watermark, null);

    const on = await bo("PUT", "/watermark", {
      body: { enabled: true, corner: "TL", widthPercent: 10, opacity: 70 },
    });
    assert.equal(on.status, 200, JSON.stringify(on.body));
    assert.equal(on.data.watermark.enabled, true);

    const { watermark } = await config();
    assert.equal(watermark.corner, "TL");
    assert.equal(watermark.widthPercent, 10);
    assert.equal(watermark.opacity, 70);
    assert.match(watermark.logoUrl, /^\/public\/uploads\/admin\/platform\/watermark\/[0-9a-f]{64}\.png\?expires=\d+&signature=/);
    const file = await ctx.get(watermark.logoUrl);
    assert.equal(file.status, 200);

    const [audit] = await ctx.sql.query(
      `SELECT action FROM platform_audit_trail WHERE action LIKE 'WATERMARK%' ORDER BY dateCreated, action`
    );
    assert.deepEqual(audit.map((a) => a.action).sort(), ["WATERMARK_LOGO_UPLOAD", "WATERMARK_UPDATE"]);
  });

  it("a new logo replaces the old file", async () => {
    const before = (await bo("GET", "/watermark")).data.watermark.logoUrl.split("?")[0];
    const up = await uploadLogo(await logoPng(500));
    assert.equal(up.status, 200);
    const after = up.data.watermark.logoUrl.split("?")[0];
    assert.notEqual(after, before);
    assert.equal((await ctx.get(after)).status, 403, "never served unsigned");
    // The old file is deleted (the test app runs in its own working directory)
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(fs.existsSync(path.join(process.cwd(), before)), false);
    assert.equal(fs.existsSync(path.join(process.cwd(), after)), true);
  });

  it("drive-session stores whether the box burned it in; Admin shows it", async () => {
    const courtId = (
      await ctx.api("POST", "/admin/courts", {
        token: admin.token,
        body: { venueId, name: "Court 1", cameraRtspUrl: "rtsp://u:p@10.0.9.1:554/stream1" },
      })
    ).data.courtId;
    const game = async () => {
      const created = await ctx.api("POST", "/admin/sessions", {
        token: admin.token,
        body: { courtId, startAt: await manila(1), durationMinutes: 5 },
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      await ctx.sql.query(`UPDATE recording_sessions SET startAt = ?, endAt = ? WHERE sessionId = ?`, [
        await manila(-20),
        await manila(-2),
        created.data.sessionId,
      ]);
      const [job] = await gameJobs(ctx, boxToken, created.data.sessionId);
      return { sessionId: created.data.sessionId, id: job.sessionVideoId };
    };
    const adminVideo = async (sessionId) =>
      (await ctx.api("GET", `/admin/sessions/${sessionId}`, { token: admin.token })).data.session.videos[0];
    const send = (id, watermarked) =>
      ctx.api("POST", `/device/game-videos/${id}/drive-session`, {
        headers: { Authorization: `Device ${boxToken}` },
        body: { sizeBytes: 1000, durationSeconds: 60, gaps: [], watermarked },
      });

    const marked = await game();
    assert.equal((await send(marked.id, true)).status, 200);
    assert.equal((await adminVideo(marked.sessionId)).watermarked, true);

    const plain = await game();
    assert.equal((await send(plain.id, false)).status, 200);
    assert.equal((await adminVideo(plain.sessionId)).watermarked, false);

    // An older box doesn't say: unknown, as for videos made before CR-065
    const old = await game();
    assert.equal((await keepGame(ctx, boxToken, old.id)).status, 200);
    assert.equal((await adminVideo(old.sessionId)).watermarked, null);

    // Players never see it
    const [[row]] = await ctx.sql.query(`SELECT shareToken FROM recording_sessions WHERE sessionId = ?`, [
      marked.sessionId,
    ]);
    const publicPage = await ctx.api("GET", `/public/sessions/${row.shareToken}`);
    assert.equal(publicPage.status, 200);
    assert.equal("watermarked" in publicPage.data.session.videos[0], false);
  });

  it("removing the logo turns the watermark off", async () => {
    const res = await bo("DELETE", "/watermark/logo");
    assert.equal(res.status, 200);
    assert.equal(res.data.watermark.enabled, false);
    assert.equal(res.data.watermark.logoUrl, null);
    assert.equal((await config()).watermark, null);
  });

  it("a heartbeat with system.watermark is accepted", async () => {
    const res = await box("POST", "/device/heartbeat", {
      cameras: [],
      capabilities: ["game-file", "drive-direct", "watermark"],
      system: { watermark: "no-encoder" },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  });
});
