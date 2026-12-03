// BUG-045 — a player's own stream address: only public internet hosts on RTMP(S) ports.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CANNOT_FIND_MESSAGE,
  isPrivateAddress,
  resolvedStreamProblem,
  STREAM_NOT_ALLOWED,
  streamAddressProblem,
} from "../src/streamHost.js";

describe("isPrivateAddress", () => {
  it("covers private, loopback, link-local, CGNAT, multicast and reserved IPv4", () => {
    for (const ip of [
      "10.1.2.3",
      "127.0.0.1",
      "169.254.1.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "255.255.255.255",
    ]) {
      assert.equal(isPrivateAddress(ip), true, ip);
    }
    for (const ip of ["8.8.8.8", "172.32.0.1", "93.184.216.34", "100.128.0.1"]) {
      assert.equal(isPrivateAddress(ip), false, ip);
    }
  });

  it("covers IPv6, including IPv4 written as IPv6", () => {
    for (const ip of [
      "::",
      "::1",
      "fd00::1",
      "fe80::1%eth0",
      "ff02::1",
      "::ffff:192.168.1.1",
      "64:ff9b::10.0.0.1",
    ]) {
      assert.equal(isPrivateAddress(ip), true, ip);
    }
    for (const ip of ["2606:4700::1111", "::ffff:8.8.8.8"]) {
      assert.equal(isPrivateAddress(ip), false, ip);
    }
    assert.equal(isPrivateAddress("not-an-ip"), true);
  });
});

describe("streamAddressProblem", () => {
  it("accepts Facebook, YouTube and a public server", () => {
    assert.equal(streamAddressProblem("rtmps://live-api-s.facebook.com:443/rtmp/key"), null);
    assert.equal(streamAddressProblem("rtmp://a.rtmp.youtube.com/live2/key"), null);
    assert.equal(streamAddressProblem("rtmp://live.example.net:1935/app/key"), null);
  });

  it("refuses private addresses, other ports, credentials and local names", () => {
    for (const url of [
      "rtmp://192.168.1.1/x",
      "rtmp://[::1]/x",
      "rtmp://localhost/x",
      "rtmp://10.0.0.5:8080/x",
      "rtmp://live.example.net:8080/x",
      "rtmp://user:pw@live.example.net/x",
      "rtmp://router/x",
      "rtmp://nas.local/x",
      "rtmp://2130706433/x",
      "rtmp://0x7f.1/x",
      "http://live.example.net/x",
    ]) {
      assert.equal(streamAddressProblem(url), STREAM_NOT_ALLOWED, url);
    }
  });
});

describe("resolvedStreamProblem", () => {
  const dns = (answers) => async (host) => {
    if (!answers[host]) throw new Error("ENOTFOUND");
    return answers[host].map((address) => ({ address }));
  };

  it("refuses a name when any of its addresses is private", async () => {
    const lookup = dns({
      "a.example.net": ["93.184.216.34", "127.0.0.1"],
      "b.example.net": ["93.184.216.34"],
    });
    assert.equal(
      await resolvedStreamProblem("rtmp://a.example.net/x/k", lookup),
      STREAM_NOT_ALLOWED
    );
    assert.equal(await resolvedStreamProblem("rtmp://b.example.net/x/k", lookup), null);
  });

  it("refuses a name that doesn't resolve", async () => {
    assert.equal(
      await resolvedStreamProblem("rtmp://c.example.net/x/k", dns({})),
      CANNOT_FIND_MESSAGE
    );
  });

  it("doesn't look up Facebook, YouTube or a public IP", async () => {
    const lookup = () => {
      throw new Error("looked up");
    };
    assert.equal(
      await resolvedStreamProblem("rtmps://live-api-s.facebook.com:443/rtmp/k", lookup),
      null
    );
    assert.equal(await resolvedStreamProblem("rtmp://a.rtmp.youtube.com/live2/k", lookup), null);
    assert.equal(await resolvedStreamProblem("rtmp://93.184.216.34/live/k", lookup), null);
  });
});
