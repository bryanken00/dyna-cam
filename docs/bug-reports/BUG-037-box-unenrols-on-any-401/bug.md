# BUG-037 · Recorder box un-enrols itself on any 401

> **Status:** Fixed · **Severity:** High · **Reported:** 2026-12-03 · **Reported by:** bryanken00 (DGSI)
> **Fix checklist:** [fix.md](fix.md)
> **Source:** [system review 2026-12-03](../../system-review-2026-12-03.md) · **Plan:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md)

## Summary

A single 401 reply on any device route makes the recorder box treat itself as revoked: it stops
recording, deletes its token and cached config, writes `revoked.json` and exits. That includes a
401 that didn't come from our API (a proxy, WAF or CDN in front of it, or the API deployed against
the wrong or a restored database). Every box in the fleet would stop recording until someone goes
on site to delete a file and re-enrol it.

## Where

- **Page / screen / endpoint:** recorder box ↔ `/api/v1/device/*`
- **Account / role:** recorder box (`Authorization: Device <token>`)
- **Environment:** every venue
- **Recorder box (edge only):** all boxes, all agent versions since revocation was added

## Steps to reproduce

1. Run a box against an API (or a proxy in front of it) that answers one device request with
   `401` and a non-JSON body, e.g. nginx `return 401;`.
2. Watch the box's log and `DATA_DIR`.

## Expected

The box treats only a confirmed revocation (our API's envelope with the token-invalid code,
repeated over time) as revoked. A stray 401 is logged and retried, and recording carries on from
the cached config meanwhile.

## Actual

The box stops all recorders and job work, deletes `device.json` and `config.json`, writes
`revoked.json` and exits. pm2 restarts it, it sees `revoked.json` and refuses to enrol again until
a person deletes the file on site.

## Root cause

- [api.js:348-349](../../../edge/src/api.js#L348-L349): any `res.status === 401` on an authenticated
  call fires `hooks.onUnauthorized()`, even when `parseEnvelope` returned nothing (the body isn't
  our API's envelope) and regardless of the error `code`.
- [index.js:286-296](../../../edge/src/index.js#L286-L296): `onUnauthorized` stops every recorder and
  job, then calls `markRevoked` and exits. No grace period, no second confirmation.
- [credentials.js:167-179](../../../edge/src/credentials.js#L167-L179): `markRevoked` removes
  `device.json` and `config.json` (the cached camera config) and writes `revoked.json`, which blocks
  automatic re-enrolment.

## Resolution

The box treats a 401 as a revocation only when it is the API's own envelope with `TOKEN_INVALID` (`edge/src/api.js` `isTokenRefusal`), and only once the API has kept refusing the token for 10 minutes with nothing accepted in between (`RevocationWatch` in `edge/src/credentials.js`, counted across restarts in `token-refused.json`). Until then it logs and keeps recording. A bare 401 from a proxy or firewall is a normal retryable error.
