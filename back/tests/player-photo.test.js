// CR-052: a player's own profile picture. It is uploaded and removed by the
// player, stored as a 512 px square JPEG in their own folder, returned as a
// signed link — and never taken from Google.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import sharp from "sharp";

import { PNG, startTestApp } from "./helpers/testApp.js";

describe("player profile picture (CR-052)", () => {
  let ctx;
  let player;
  let picture; // a real 800×600 PNG
  let playerId;

  const fileOf = (link) => path.join(ctx.workDir, link.split("?")[0].replace(/^\//, ""));
  const folderOf = () => path.join(ctx.workDir, "public/uploads/admin/player-photos", playerId);
  const upload = (buffer, type = "image/png", name = "me.png", token = player.token) =>
    ctx.api("PUT", "/player/me/photo", { player: token, form: [["photo", buffer, type, name]] });

  before(async () => {
    ctx = await startTestApp();
    player = await ctx.signInPlayer({ email: "photo@example.test", name: "Photo Player" });
    [[{ playerId }]] = await ctx.sql.query(`SELECT playerId FROM players WHERE email = ?`, [
      player.email,
    ]);
    picture = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 20, g: 90, b: 160 } },
    })
      .png()
      .toBuffer();
  });

  after(() => ctx?.stop());

  it("starts with no picture", async () => {
    const me = await ctx.api("GET", "/player/me", { player: player.token });
    assert.equal(me.data.player.photoUrl, null);
  });

  it("saves an upload as a signed 512 px square JPEG", async () => {
    const res = await upload(picture);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const link = res.data.player.photoUrl;
    assert.match(link, /^\/public\/uploads\/admin\/player-photos\/[^/]+\/[0-9a-f]{64}\.jpg\?expires=/);
    assert.ok(link.includes(playerId));

    const served = await ctx.get(link);
    assert.equal(served.status, 200);
    const meta = await sharp(Buffer.from(await served.arrayBuffer())).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ["jpeg", 512, 512]);

    // Only the square copy is kept — not what the player sent
    assert.deepEqual(fs.readdirSync(folderOf()), [path.basename(fileOf(link))]);

    const me = await ctx.api("GET", "/player/me", { player: player.token });
    assert.equal(me.data.player.photoUrl.split("?")[0], link.split("?")[0]);
  });

  it("replaces the old picture and removes its file", async () => {
    const before = (await ctx.api("GET", "/player/me", { player: player.token })).data.player.photoUrl;
    const res = await upload(await sharp(picture).webp().toBuffer(), "image/webp", "me.webp");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.notEqual(res.data.player.photoUrl.split("?")[0], before.split("?")[0]);
    assert.equal(fs.existsSync(fileOf(before)), false);
    assert.equal(fs.readdirSync(folderOf()).length, 1);
  });

  it("refuses a file that isn't a picture it can read, and keeps the current one", async () => {
    const current = (await ctx.api("GET", "/player/me", { player: player.token })).data.player.photoUrl;

    // Passes the type check (PNG signature) but isn't a picture
    const broken = await upload(PNG);
    assert.equal(broken.status, 400);
    // Not an allowed type
    const gif = await upload(Buffer.from("GIF89a-------"), "image/gif", "me.gif");
    assert.equal(gif.status, 400);
    const none = await ctx.api("PUT", "/player/me/photo", { player: player.token, form: [["other", "x"]] });
    assert.equal(none.status, 400);

    const me = await ctx.api("GET", "/player/me", { player: player.token });
    assert.equal(me.data.player.photoUrl.split("?")[0], current.split("?")[0]);
    assert.equal(fs.readdirSync(folderOf()).length, 1, "nothing left behind");
  });

  it("needs a signed-in player", async () => {
    const res = await ctx.api("PUT", "/player/me/photo", { form: [["photo", picture, "image/png", "me.png"]] });
    assert.equal(res.status, 401);
    assert.equal((await ctx.api("DELETE", "/player/me/photo")).status, 401);
  });

  it("can't be deleted by staff through /upload/file", async () => {
    const { token } = await ctx.owner();
    const current = (await ctx.api("GET", "/player/me", { player: player.token })).data.player.photoUrl;
    const res = await ctx.api("DELETE", "/upload/file", { token, body: { path: current } });
    assert.equal(res.status, 404);
    assert.ok(fs.existsSync(fileOf(current)));
  });

  it("keeps the picture through a new Google sign-in", async () => {
    const current = (await ctx.api("GET", "/player/me", { player: player.token })).data.player.photoUrl;
    const again = await ctx.signInPlayer({ email: player.email, name: "Photo Player", completeProfile: false });
    const me = await ctx.api("GET", "/player/me", { player: again.token });
    assert.equal(me.data.player.photoUrl.split("?")[0], current.split("?")[0]);
  });

  it("removes the picture and its file", async () => {
    const current = (await ctx.api("GET", "/player/me", { player: player.token })).data.player.photoUrl;
    const res = await ctx.api("DELETE", "/player/me/photo", { player: player.token });
    assert.equal(res.status, 200);
    assert.equal(res.data.player.photoUrl, null);
    assert.equal(fs.existsSync(fileOf(current)), false);
    const [[row]] = await ctx.sql.query(`SELECT photoUrl FROM players WHERE playerId = ?`, [playerId]);
    assert.equal(row.photoUrl, null);
  });

  it("never shows a Google photo saved before this change", async () => {
    await ctx.sql.query(`UPDATE players SET photoUrl = ? WHERE playerId = ?`, [
      "https://lh3.googleusercontent.com/old",
      playerId,
    ]);
    const me = await ctx.api("GET", "/player/me", { player: player.token });
    assert.equal(me.data.player.photoUrl, null);
  });
});
