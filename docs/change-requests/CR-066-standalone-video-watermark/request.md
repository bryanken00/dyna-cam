# CR-066 · Video watermark, set in Admin (standalone)

> **Status:** In progress · **Requested:** 2026-12-17 · **Requested by:** bryanken00 · **Size:** M
> **Checklist:** [checklist.md](checklist.md) · **Plan:** — (main's PLAN-014) · **Related:** main's CR-065 / PLAN-014 (DGSports watermark on game videos, set in the back office), CR-053 (standalone edition), CR-063 (DiGiSports Cam logo)

## Requested change

On the standalone edition, every game video and save gets the **DiGiSports Cam logo** burned
into a corner before the recorder box sends it to Google Drive. The logo comes pre-loaded (the
`watermark.png` artwork) and staff change it in the **Admin portal** → **Watermark**: replace or
remove the logo, choose the corner, the size and the opacity, and turn it on or off, with a
preview of the logo on a court.

### Revisions

- 2026-12-22 (bryanken00): **two logos, left and right** — e.g. DiGiSports Cam on one side and the
  venue's own logo (The Big Pickle) on the other. Each logo has its own corner, size and opacity;
  the two can't share a corner. Logo 2 is optional, and with only one logo it works as before.

## Today

Standalone game videos are copied straight from the camera, with no logo. `main` already has the
watermark (its CR-065 / PLAN-014), but it is set by a super admin in the **back office**, and the
standalone edition has no back office, so there is nowhere to set it.

## Why

The videos players take home should carry the DiGiSports Cam brand.

## Scope

**In**

- The recorder box's watermark from `main` (encode the game with the logo laid over it when the
  box has a hardware encoder; otherwise, or if the encode fails, the plain copy, so a video is never held back).
- The same storage as `main` (one install-wide setting), so a later merge from `main` stays clean.
- Admin → **Watermark** page (the back office's Settings page, moved): logo upload / replace /
  remove, corner, size, opacity, on/off, preview, and whether the venue's recorder box can add it.
- (2026-12-22) A second, optional logo with its own corner, size and opacity.
- The `watermark.png` artwork (trimmed to the logo) as the logo a new install starts with, turned on.
- "No watermark" on a video in Admin → Sessions when the box sent it without the logo.

**Out**

- The back office page (not in this edition).
- The venue's own "Watermark logo" on the venue form (the old 60-second clips; unchanged).
- Re-encoding videos made before.

## Acceptance criteria

- Admin's sidebar has **Watermark**; it shows the DiGiSports Cam logo on a court preview.
- Changing the corner, size or opacity moves / resizes / fades the logo in the preview, and Save keeps it.
- Replace logo takes a PNG (at least 200 pixels wide, up to 1 MB); Remove logo turns the watermark off.
- The page says whether the venue's recorder box adds the watermark, and why not when it can't.
- A game recorded with the watermark on has the logo in the chosen corner in its Google Drive video.
- With the watermark off, games come out exactly as before.
- (2026-12-22) A second logo can be uploaded; the preview and the video show both, each in its own
  corner. Putting both in the same corner is refused. Removing one keeps the other; removing the
  last one turns the watermark off.

## Impact

| Area | Detail |
| --- | --- |
| Screens | New Admin → Watermark page; Sessions' video row gains "No watermark" |
| Data | Migration `063_platform_settings_watermark.sql`, the same file as `main` (`platform_settings`, `session_videos.watermarked`); setup seeds the logo once. The second logo is four more `platform_settings` keys (`watermark2*`), no migration |
| Build / rollout | Recorder box update (`edge/`). An older box ignores the setting and keeps copying; the new box with an older API sees no `watermark` and copies. A box from before the two-logo revision adds only the first logo (`/device/config` keeps its one-logo fields) |
| Permissions | No new permission: viewing needs Venues (read), changing needs Venues (write); the Owner has both |
| Existing users | Videos made after the update carry the logo (setup turns it on); nothing else changes |
| Size | M: port of main's edge + device API, a new Admin endpoint and page |

## Open questions

- [ ] A box with no hardware encoder (only `libx264`) sends videos without the logo unless
      `WATERMARK_SOFTWARE=true` in `edge/.env.standalone` (encoding on the CPU takes about as long
      as the game). Left off by default, as on `main`; the Watermark page says so.

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-17 | asked directly |
