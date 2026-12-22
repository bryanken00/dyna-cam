// CR-065 / PLAN-014 — the watermark on game videos and saves. CR-066 (standalone): set in
// Admin → Watermark (Venues permission) instead of the back office; recorder boxes read it
// in /device/config and report in drive-session whether they burned it in, and in their
// heartbeat whether they can; Admin → Sessions shows it per video. CR-066 revision: up to
// two logos (e.g. left and right), each with its own corner, size and opacity.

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

describe("video watermark in Admin (CR-065, CR-066)", () => {
  let ctx;
  let admin;
  let reader;
  let venueId;
  let boxToken;

  const bo = (method, url, opts = {}) =>
    ctx.api(method, `/admin/watermark${url}`, { token: admin.token, ...opts });
  const box = (method, url, body) =>
    ctx.api(method, url, { headers: { Authorization: `Device ${boxToken}` }, body });
  const config = async () => (await box("GET", "/device/config")).data;
  const uploadLogo = (bytes, name = "logo.png", type = "image/png", url = "/logo") =>
    bo("POST", url, { form: [["logo", bytes, type, name]] });
  const logo1 = (res) => res.data.watermark.logos[0];
  const logo2 = (res) => res.data.watermark.logos[1];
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
    admin = await ctx.createStaff("Admin", { access: "write" });
    reader = await ctx.createStaff("Reader", { access: "read" });
    venueId = (await ctx.api("POST", "/admin/venues", { token: admin.token, body: { name: "Mark Courts" } }))
      .data.venueId;
    boxToken = (await ctx.pairBox(admin.token, venueId, "Box")).data.token;
  });
  after(() => ctx?.stop());

  it("starts off with defaults, and boxes get no watermark", async () => {
    const res = await bo("GET", "");
    assert.equal(res.status, 200);
    assert.deepEqual(res.data.watermark, {
      enabled: false,
      logos: [
        { slot: 1, logoUrl: null, corner: "BR", widthPercent: 12, opacity: 85 },
        { slot: 2, logoUrl: null, corner: "BL", widthPercent: 12, opacity: 85 },
      ],
    });
    assert.equal((await config()).watermark, null);
  });

  it("lists the venue's recorder box and what it does with the watermark", async () => {
    // Not reported yet (and a box from before the watermark has no "watermark" capability)
    let res = await bo("GET", "");
    assert.deepEqual(res.data.boxes, [{ name: "Box", online: true, watermark: "unknown" }]);
    await box("POST", "/device/heartbeat", { cameras: [], capabilities: ["game-file", "drive-direct"] });
    res = await bo("GET", "");
    assert.deepEqual(res.data.boxes, [{ name: "Box", online: true, watermark: "old-software" }]);
  });

  it("Venues read sees it but can't change it; no Venues access is refused", async () => {
    const read = await ctx.api("GET", "/admin/watermark", { token: reader.token });
    assert.equal(read.status, 200);
    const put = await ctx.api("PUT", "/admin/watermark", { token: reader.token, body: { opacity: 50 } });
    assert.equal(put.status, 403);
    const upload = await ctx.api("POST", "/admin/watermark/logo", {
      token: reader.token,
      form: [["logo", await logoPng(300), "image/png", "logo.png"]],
    });
    assert.equal(upload.status, 403);
    const nobody = await ctx.createStaff("Nobody");
    assert.equal((await ctx.api("GET", "/admin/watermark", { token: nobody.token })).status, 403);
    assert.equal((await ctx.api("GET", "/admin/watermark")).status, 401);
    // CR-053: no back office in this edition
    assert.equal((await ctx.api("GET", "/backoffice/settings/watermark", { token: admin.token })).status, 404);
    assert.deepEqual(await settingRows(), []);
  });

  it("won't turn on without a logo", async () => {
    const res = await bo("PUT", "", { body: { enabled: true } });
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
    for (const body of [
      { corner: "MID" },
      { widthPercent: 40 },
      { opacity: 10 },
      { other: 1 },
      { corner2: "MID" },
      { widthPercent2: 4 },
      { opacity2: 101 },
    ]) {
      const res = await bo("PUT", "", { body });
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    // Only logo 1 or 2
    const third = await uploadLogo(PNG, "logo.png", "image/png", "/logo/3");
    assert.equal(third.status, 400);
    assert.equal((await bo("DELETE", "/logo/0")).status, 400);
  });

  it("uploads the logo, turns it on, and boxes get it signed in /device/config", async () => {
    const up = await uploadLogo(await logoPng(400));
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.match(logo1(up).logoUrl, /\/public\/uploads\/admin\/platform\/watermark\/[0-9a-f]{64}\.png\?expires=/);
    // Uploading alone doesn't turn it on
    assert.equal((await config()).watermark, null);

    const on = await bo("PUT", "", {
      body: { enabled: true, corner: "TL", widthPercent: 10, opacity: 70 },
    });
    assert.equal(on.status, 200, JSON.stringify(on.body));
    assert.equal(on.data.watermark.enabled, true);

    const { watermark } = await config();
    assert.equal(watermark.corner, "TL");
    assert.equal(watermark.widthPercent, 10);
    assert.equal(watermark.opacity, 70);
    assert.match(watermark.logoUrl, /^\/public\/uploads\/admin\/platform\/watermark\/[0-9a-f]{64}\.png\?expires=\d+&signature=/);
    // CR-066: the list of logos, for boxes that add two
    assert.deepEqual(watermark.logos, [
      { logoUrl: watermark.logoUrl, corner: "TL", widthPercent: 10, opacity: 70 },
    ]);
    const file = await ctx.get(watermark.logoUrl);
    assert.equal(file.status, 200);

    // In the company's audit trail, by the staff member
    const [audit] = await ctx.sql.query(
      `SELECT action, accountId FROM audit_trail WHERE module = 'watermark' ORDER BY id`
    );
    assert.deepEqual(
      audit.map((a) => a.action),
      ["CREATE", "UPDATE"]
    );
    assert.ok(audit.every((a) => a.accountId === admin.accountId));
    const [[who]] = await ctx.sql.query(
      `SELECT updatedBy FROM platform_settings WHERE settingKey = 'watermarkEnabled'`
    );
    assert.equal(who.updatedBy, admin.accountId);
  });

  it("a new logo replaces the old file", async () => {
    const before = logo1(await bo("GET", "")).logoUrl.split("?")[0];
    const up = await uploadLogo(await logoPng(500));
    assert.equal(up.status, 200);
    const after = logo1(up).logoUrl.split("?")[0];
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

  it("CR-066: a second logo goes in its own corner, and boxes get both", async () => {
    // Logo 1 is in TL; logo 2 defaults to BL
    const up = await uploadLogo(await logoPng(300), "venue.png", "image/png", "/logo/2");
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.equal(logo2(up).corner, "BL");
    assert.match(logo2(up).logoUrl, /\/public\/uploads\/admin\/platform\/watermark\/[0-9a-f]{64}\.png\?expires=/);
    assert.notEqual(logo2(up).logoUrl.split("?")[0], logo1(up).logoUrl.split("?")[0]);

    const set = await bo("PUT", "", { body: { corner: "BR", corner2: "BL", widthPercent2: 16, opacity2: 60 } });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    const { watermark } = await config();
    assert.equal(watermark.logos.length, 2);
    assert.deepEqual(
      watermark.logos.map(({ corner, widthPercent, opacity }) => ({ corner, widthPercent, opacity })),
      [
        { corner: "BR", widthPercent: 10, opacity: 70 },
        { corner: "BL", widthPercent: 16, opacity: 60 },
      ]
    );
    // An older box reads only the top-level fields: logo 1
    assert.equal(watermark.corner, "BR");
    assert.equal(watermark.logoUrl, watermark.logos[0].logoUrl);
    assert.equal((await ctx.get(watermark.logos[1].logoUrl)).status, 200);
  });

  it("CR-066: two logos never share a corner", async () => {
    for (const body of [{ corner2: "BR" }, { corner: "BL" }, { corner: "TR", corner2: "TR" }]) {
      const res = await bo("PUT", "", { body });
      assert.equal(res.status, 409, JSON.stringify(body));
      assert.equal(res.body.code, "WATERMARK_SAME_CORNER");
    }
    // Swapping both at once is fine
    const swap = await bo("PUT", "", { body: { corner: "BL", corner2: "BR" } });
    assert.equal(swap.status, 200);
    assert.deepEqual([logo1(swap).corner, logo2(swap).corner], ["BL", "BR"]);
    await bo("PUT", "", { body: { corner: "BR", corner2: "BL" } });
  });

  it("CR-066: removing one logo keeps the other on", async () => {
    const before = logo2(await bo("GET", "")).logoUrl.split("?")[0];
    const res = await bo("DELETE", "/logo/2");
    assert.equal(res.status, 200);
    assert.equal(res.data.watermark.enabled, true);
    assert.equal(logo2(res).logoUrl, null);
    assert.ok(logo1(res).logoUrl);
    const { watermark } = await config();
    assert.equal(watermark.logos.length, 1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(fs.existsSync(path.join(process.cwd(), before)), false);
  });

  it("CR-066: a logo added where the other sits moves to a free corner", async () => {
    // Logo 2 was left at BL; put logo 1 there, then upload logo 2 again
    await bo("PUT", "", { body: { corner: "BL" } });
    const up = await uploadLogo(await logoPng(300), "venue.png", "image/png", "/logo/2");
    assert.equal(up.status, 200);
    assert.equal(logo1(up).corner, "BL");
    assert.notEqual(logo2(up).corner, "BL");
  });

  it("CR-066: only logo 2 left still watermarks; the last one removed turns it off", async () => {
    let res = await bo("DELETE", "/logo");
    assert.equal(res.status, 200);
    assert.equal(res.data.watermark.enabled, true);
    const { watermark } = await config();
    assert.equal(watermark.logos.length, 1);
    assert.equal(watermark.logoUrl, watermark.logos[0].logoUrl, "logo 2 is what an older box gets");
    assert.equal(watermark.corner, logo2(res).corner);

    res = await bo("DELETE", "/logo/2");
    assert.equal(res.data.watermark.enabled, false);
    assert.deepEqual(
      res.data.watermark.logos.map((l) => l.logoUrl),
      [null, null]
    );
    assert.equal((await config()).watermark, null);
  });

  it("a heartbeat with system.watermark is accepted", async () => {
    const res = await box("POST", "/device/heartbeat", {
      cameras: [],
      capabilities: ["game-file", "drive-direct", "watermark"],
      system: { watermark: "no-encoder" },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    // Admin → Watermark shows why the box sends videos without it
    const page = await bo("GET", "");
    assert.deepEqual(page.data.boxes, [{ name: "Box", online: true, watermark: "no-encoder" }]);
  });
});
