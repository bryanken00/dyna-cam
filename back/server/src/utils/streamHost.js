import net from "node:net";

/**
 * BUG-045: a player's own stream address ("Other" platform) is dialled by the venue's
 * recorder box, which sits on the venue LAN next to the cameras. Only a public internet
 * host on a normal RTMP(S) port may be saved — never an address inside a private
 * network, and never a name that only resolves inside one. The box checks again after
 * resolving the name (DNS can point anywhere): edge/src/streamHost.js.
 *
 * Staff-entered court streams aren't checked (decided 2026-12-03): staff may stream to
 * a server of their own.
 */

/** RTMP's own port, RTMPS's usual one, or none (the scheme's default). */
export const ALLOWED_STREAM_PORTS = new Set(["", "1935", "443"]);

const V4_BLOCKED = [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, broadcast
];

const v4ToInt = (ip) => ip.split(".").reduce((n, part) => n * 256 + Number(part), 0);

// Compare the top `bits` bits with division, not `&` (JS bit operators are signed 32-bit)
const inV4Range = (ip, [base, bits]) =>
  Math.floor(v4ToInt(ip) / 2 ** (32 - bits)) === Math.floor(v4ToInt(base) / 2 ** (32 - bits));

/** The 8 groups of an IPv6 address as numbers (an IPv4 tail folded in). */
const v6Groups = (ip) => {
  let address = ip.toLowerCase().split("%")[0];
  if (address.includes(".")) {
    const tail = address.slice(address.lastIndexOf(":") + 1);
    const [a, b, c, d] = tail.split(".").map(Number);
    address = `${address.slice(0, address.lastIndexOf(":") + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, rest] = address.split("::");
  const headGroups = head ? head.split(":") : [];
  const restGroups = rest === undefined ? [] : rest ? rest.split(":") : [];
  const fill = rest === undefined ? [] : Array(8 - headGroups.length - restGroups.length).fill("0");
  return [...headGroups, ...fill, ...restGroups].map((group) => parseInt(group || "0", 16));
};

/** True for an IP address that isn't a public internet address. */
export const isPrivateAddress = (ip) => {
  if (net.isIPv4(ip)) return V4_BLOCKED.some((range) => inV4Range(ip, range));
  if (!net.isIPv6(ip)) return true; // not an address at all: refuse
  const g = v6Groups(ip);
  const embeddedV4 = () => `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return isPrivateAddress(embeddedV4()); // ::ffff:a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b) return isPrivateAddress(embeddedV4()); // NAT64
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 old site-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  return false;
};

const LOCAL_SUFFIXES = [".localhost", ".local", ".lan", ".home", ".internal", ".intranet", ".corp", ".home.arpa"];

/**
 * Why a player's stream address can't be used, or null when it can.
 * @param {string} value - e.g. "rtmp://live.example.com/app/key"
 * @returns {string|null}
 */
export const streamAddressProblem = (value) => {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return "Enter the full address starting with rtmp:// or rtmps://";
  }
  if (!["rtmp:", "rtmps:"].includes(parsed.protocol)) {
    return "Enter the full address starting with rtmp:// or rtmps://";
  }
  if (parsed.username || parsed.password) return "That stream address isn't allowed";
  if (!ALLOWED_STREAM_PORTS.has(parsed.port)) {
    return "That stream address isn't allowed — use the platform's port 1935 or 443";
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return "Enter the full address starting with rtmp:// or rtmps://";
  if (net.isIP(host)) {
    return isPrivateAddress(host) ? "That stream address isn't allowed" : null;
  }
  // Names: one label ("router"), local names, and anything that only looks like a number
  // (rtmp:// isn't a web scheme, so "2130706433" or "0x7f.1" stay as typed — ffmpeg would
  // still read them as 127.0.0.1)
  if (!host.includes(".")) return "That stream address isn't allowed";
  if (host === "localhost" || LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return "That stream address isn't allowed";
  }
  if (host.split(".").every((label) => /^(0x[0-9a-f]*|\d+)$/i.test(label))) {
    return "That stream address isn't allowed";
  }
  return null;
};
