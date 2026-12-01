# BUG-022 · A player-hosted Open Play with a fee is missing from the Open Play list

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-11-30 · **Reported by:** QA review (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

A session a player hosts with a fee (paid to the host at the court) disappears from Discover → Open Play when the venue's company doesn't take online payment, though its own link still works.

## Where

- **Page / screen / endpoint:** player app → Discover → Open Play · `GET /api/v1/public/open-play`
- **Account / role:** players browsing; the host
- **Environment:** all

## Steps to reproduce

1. At a venue whose company has no online payment, host Open Play on your booking with a fee.
2. Open Discover → Open Play on that day.

## Expected

The session is listed (its fee is paid to the host, not online).

## Actual

It isn't listed; only its direct link shows it.

## Root cause

`payable()` in [open-play.controller.js:78-90](../../../back/server/src/controllers/v1/public/open-play.controller.js#L78) drops every
session with `pricePerHead > 0` at a venue that can't pay online, without exempting hosted
sessions. The single-session GET does exempt them (`Boolean(session.hostName) || …`).

## Resolution

`payable()` in `back/server/src/controllers/v1/public/open-play.controller.js` keeps player-hosted sessions. No API test: the test app always runs the payment sandbox, so a venue without online payment can't be set up there; the condition mirrors the single-session page's.
