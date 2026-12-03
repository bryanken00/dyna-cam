/**
 * BUG-043: `trust proxy` from TRUST_PROXY — "loopback" (nginx on this server, the
 * runbook's setup), a hop count ("1"), a comma list of addresses/subnets, or
 * "false". Not set: nothing when the API serves HTTPS itself (`certPath`), else one
 * hop (the old behaviour, for an existing proxy setup).
 */
export const trustProxySetting = (env) => {
  const raw = String(env.TRUST_PROXY ?? "").trim();
  if (!raw) return env.certPath ? false : 1;
  if (/^(false|0|no|off)$/i.test(raw)) return false;
  if (/^(true)$/i.test(raw)) return 1; // never "trust everything"
  if (/^\d+$/.test(raw)) return parseInt(raw, 10);
  return raw.split(",").map((part) => part.trim()).filter(Boolean);
};
