// BUG-045 — a player's own stream address must be a public internet host on
// port 1935 / 443 (or none): the venue's recorder box dials it from the venue LAN.

import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

describe("player stream addresses (BUG-045)", () => {
  let streamAddressProblem;
  let isPrivateAddress;
  before(async () => {
    ({ streamAddressProblem, isPrivateAddress } = await import("../server/src/utils/streamHost.js"));
  });

  it("takes Facebook, YouTube and other public RTMP(S) servers", () => {
    for (const url of [
      "rtmps://live-api-s.facebook.com:443/rtmp/FB-123",
      "rtmp://a.rtmp.youtube.com/live2/abcd-efgh",
      "rtmp://live.twitch.tv:1935/app/live_123",
      "rtmps://live.example.com/app/key",
      "rtmp://8.8.8.8/app/key",
      "rtmp://[2606:4700::1111]/app/key",
    ]) {
      assert.equal(streamAddressProblem(url), null, url);
    }
  });

  it("refuses private, loopback, link-local, CGNAT and multicast addresses", () => {
    for (const url of [
      "rtmp://192.168.1.1/x",
      "rtmp://10.0.0.5/x",
      "rtmp://172.16.4.2/x",
      "rtmp://172.31.255.255/x",
      "rtmp://127.0.0.1/x",
      "rtmp://169.254.169.254/x",
      "rtmp://100.64.0.1/x",
      "rtmp://224.0.0.1/x",
      "rtmp://0.0.0.0/x",
      "rtmp://[::1]/x",
      "rtmp://[::]/x",
      "rtmp://[fd00::5]/x",
      "rtmp://[fe80::1]/x",
      "rtmp://[::ffff:192.168.1.1]/x",
      "rtmp://[64:ff9b::a00:1]/x",
    ]) {
      assert.match(streamAddressProblem(url) || "", /isn't allowed/, url);
    }
  });

  it("refuses local names and numbers written as names", () => {
    for (const url of [
      "rtmp://localhost/x",
      "rtmp://cam.localhost/x",
      "rtmp://router/x",
      "rtmp://nas.local/x",
      "rtmp://printer.lan/x",
      "rtmp://box.home.arpa/x",
      "rtmp://2130706433/x",
      "rtmp://0x7f.1/x",
      "rtmp://127.1/x",
      "rtmp://user:pw@live.example.com/x",
    ]) {
      assert.match(streamAddressProblem(url) || "", /isn't allowed/, url);
    }
  });

  it("allows only port 1935, 443 or none", () => {
    assert.match(streamAddressProblem("rtmp://live.example.com:8080/x"), /port 1935 or 443/);
    assert.match(streamAddressProblem("rtmp://live.example.com:22/x"), /port 1935 or 443/);
    assert.equal(streamAddressProblem("rtmp://live.example.com:1935/x"), null);
    assert.equal(streamAddressProblem("rtmps://live.example.com:443/x"), null);
  });

  it("knows a public address from a private one", () => {
    assert.equal(isPrivateAddress("172.15.255.255"), false);
    assert.equal(isPrivateAddress("172.32.0.1"), false);
    assert.equal(isPrivateAddress("100.63.255.255"), false);
    assert.equal(isPrivateAddress("100.128.0.1"), false);
    assert.equal(isPrivateAddress("1.1.1.1"), false);
    assert.equal(isPrivateAddress("2001:4860:4860::8888"), false);
    assert.equal(isPrivateAddress("not-an-ip"), true);
  });
});
