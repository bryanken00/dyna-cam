import dns from "node:dns";
import net from "node:net";

/**
 * BUG-045: a player's own stream address is dialled by this box, which sits on the
 * venue LAN next to the cameras. Only a public internet host on a normal RTMP(S) port
 * may be used — never an address inside a private network. The API refuses such
 * addresses when they are saved (back/server/src/utils/streamHost.js, same ranges);
 * the box checks again after resolving the name, because DNS can point anywhere.
 *
 * Staff-entered court streams aren't checked (decided 2026-12-03).
 */

export const STREAM_NOT_ALLOWED = "That stream address isn't allowed";
export const CANNOT_FIND_MESSAGE = "Can't find the stream server — check the address";

/** RTMP's own port, RTMPS's usual one, or none (the scheme's default). */
const ALLOWED_PORTS = new Set(["", "1935", "443"]);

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
    const cut = address.lastIndexOf(":") + 1;
    const [a, b, c, d] = address.slice(cut).split(".").map(Number);
    address = `${address.slice(0, cut)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, rest] = address.split("::");
  const headGroups = head ? head.split(":") : [];
  const restGroups = rest === undefined ? [] : rest ? rest.split(":") : [];
  const fill = rest === undefined ? [] : Array(8 - headGroups.length - restGroups.length).fill("0");
  return [...headGroups, ...fill, ...restGroups].map((group) => parseInt(group || "0", 16));
};

/** True for an IP address that isn't a public internet address (or isn't an address). */
export const isPrivateAddress = (ip) => {
  if (net.isIPv4(ip)) return V4_BLOCKED.some((range) => inV4Range(ip, range));
  if (!net.isIPv6(ip)) return true;
  const g = v6Groups(ip);
  const embeddedV4 = () => `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return isPrivateAddress(embeddedV4());
  if (g[0] === 0x64 && g[1] === 0xff9b) return isPrivateAddress(embeddedV4()); // NAT64
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 old site-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  return false;
};

const LOCAL_SUFFIXES = [
  ".localhost",
  ".local",
  ".lan",
  ".home",
  ".internal",
  ".intranet",
  ".corp",
  ".home.arpa",
];

/** The host of a stream address, lower-case, without brackets or a trailing dot ("" if none). */
export const streamHost = (url) => {
  try {
    return new URL(url).hostname
      .toLowerCase()
      .replace(/^\[|\]$/g, "")
      .replace(/\.$/, "");
  } catch {
    return "";
  }
};

/** Facebook's and YouTube's ingest hosts: known public servers, never looked up. */
export const isKnownPlatformHost = (host) => /(^|\.)facebook\.com$|(^|\.)youtube\.com$/.test(host);

/**
 * Why a player's stream address can't be used, from the address alone (no lookup),
 * or null. Credentials, other ports, private IPs and local or number-only names.
 */
export function streamAddressProblem(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return STREAM_NOT_ALLOWED;
  }
  if (!["rtmp:", "rtmps:"].includes(parsed.protocol)) return STREAM_NOT_ALLOWED;
  if (parsed.username || parsed.password) return STREAM_NOT_ALLOWED;
  if (!ALLOWED_PORTS.has(parsed.port)) return STREAM_NOT_ALLOWED;
  const host = streamHost(url);
  if (!host) return STREAM_NOT_ALLOWED;
  if (net.isIP(host)) return isPrivateAddress(host) ? STREAM_NOT_ALLOWED : null;
  if (!host.includes(".")) return STREAM_NOT_ALLOWED;
  if (host === "localhost" || LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return STREAM_NOT_ALLOWED;
  }
  // rtmp:// isn't a web scheme, so "2130706433" or "0x7f.1" stay as typed — ffmpeg
  // would still read them as 127.0.0.1
  if (host.split(".").every((label) => /^(0x[0-9a-f]*|\d+)$/i.test(label))) {
    return STREAM_NOT_ALLOWED;
  }
  return null;
}

/** Every address of a name: [{ address, family }] (dns.lookup, so /etc/hosts counts too). */
export const lookupAll = (host) => dns.promises.lookup(host, { all: true, verbatim: true });

const LOOKUP_TIMEOUT_MS = 5000;

/**
 * Why a player's stream can't start: the address check, then every address its name
 * resolves to must be public. A name that doesn't resolve can't be checked, so it is
 * refused too (ffmpeg couldn't reach it either). → message or null.
 * @param {string} url
 * @param {(host: string) => Promise<Array<{address: string}>>} [lookup]
 */
export async function resolvedStreamProblem(url, lookup = lookupAll) {
  const problem = streamAddressProblem(url);
  if (problem) return problem;
  const host = streamHost(url);
  if (net.isIP(host) || isKnownPlatformHost(host)) return null;
  let timer;
  try {
    const addresses = await Promise.race([
      lookup(host),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("lookup timed out")), LOOKUP_TIMEOUT_MS);
      }),
    ]);
    const list = (Array.isArray(addresses) ? addresses : [addresses]).map((a) => a?.address ?? a);
    if (!list.length || list.some((address) => isPrivateAddress(String(address)))) {
      return STREAM_NOT_ALLOWED;
    }
    return null;
  } catch {
    return CANNOT_FIND_MESSAGE;
  } finally {
    clearTimeout(timer);
  }
}
