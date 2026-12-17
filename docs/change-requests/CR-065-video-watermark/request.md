# CR-065 · Our own watermark on recorded videos

> **Status:** In progress · **Requested:** 2026-12-17 · **Requested by:** bryanken00, DGSI · **Size:** L
> **Checklist:** [checklist.md](checklist.md) · **Plan:** [PLAN-014](../../plans/PLAN-014-game-video-watermark/plan.md) · **Related:** CR-006 (one file per game), CR-013 (save the last minutes), CR-040 (videos only on the box and Google Drive)

## Requested change

Every video a player gets — the whole game and every "save the last N minutes" — carries the
DGSports logo burned into the picture, so a video shared on Facebook, Messenger or TikTok always
shows where it was recorded. DGSports chooses the logo and where it sits, once, in the back office,
and every venue's videos use it.

## Today

- Whole-game videos and saves are **exact copies** of the camera's recording. Nothing is added to
  the picture: no logo, no text.
- Only the old 60-second clips (retired in CR-027) had a logo: the venue's own logo from Admin →
  Venues, bottom-right. Clips saved back then still have it, but no new clips are made.
- There is nowhere to set a DGSports-wide logo or watermark.

## Why

Players share their games. Today a shared video doesn't say DGSports anywhere, so every share
is free footage with no brand on it. A watermark turns each share into advertising, and makes it
clear the video came from a DGSports court.

## Scope

**In**

- One DGSports watermark for the whole platform, set by a super admin in the back office: the
  logo image (PNG with a transparent background), on/off, which corner, size and opacity.
- The watermark is burned into every new whole-game video and every new save, on every camera,
  before the video goes to the court's Google Drive.
- If a recorder box can't add the watermark (old box software, no hardware video encoder, or the
  encode fails), the player still gets the video, just without the watermark. A video is never
  lost or held back because of the watermark.
- Admin's video list shows whether each video has the watermark (support can see why one doesn't).

**Out** (see Open questions)

- Live streams to Facebook / YouTube and the courtside live view.
- A company's or venue's own logo instead of (or next to) DGSports' (white-label).
- Videos made before this change: they stay as they are.
- Moving text such as the date, court name or score.

## Acceptance criteria

- A super admin can upload the logo in the back office, see a preview of how it will sit on a
  video, choose the corner, size and opacity, and turn it on or off.
- After that, a new game recorded at any venue reaches Google Drive with the logo in the chosen
  corner, on both cameras of a two-camera court.
- A "save the last N minutes" has the logo too.
- Turning the watermark off: the next videos come out without it, exactly like today.
- The video still plays smoothly, with the sound in sync, and looks about as sharp as today.
- A box that can't add the watermark still sends the video, and Admin shows "No watermark" on it.
- Older videos and videos already on Drive are unchanged.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Back office: a new **Video watermark** setting (upload, preview, corner, size, opacity, on/off). Admin → Sessions: a "No watermark" mark on a video without it. No player-app or mobile-app change. |
| Data | **Migration:** a platform-wide settings table (the watermark's logo path and options) and a `watermarked` flag on each game video. |
| Build / rollout | **Recorder box update** at every venue: the box gets the watermark step. Old boxes keep working against the new API and keep sending copies without a watermark until they are updated. No new mobile-app build. |
| Permissions | Back office only (super admins). No new Admin permission. Every change goes to the back office Activity log. |
| Existing users | Players see the logo on new videos. Each video **reaches Drive later than today**: the box must re-encode the video to add the logo. That's an estimated 5–15 minutes per hour of game on a box with Intel Quick Sync, to be measured first (PLAN-014). Nothing breaks for anyone, so this isn't a breaking change. |
| Size | L: a new encode step on the recorder box (with fallbacks, tests and a real-box benchmark), an API setting plus a migration, and one back-office page. |

## Open questions

Answered 2026-12-17 (bryanken00: "go with your recommendations"):

- [x] **Which logo?** DGSports only.
- [x] **Live streams too?** No, not in this CR.
- [x] **White-label:** No, not in this CR (can be added later per company).
- [x] **Box without a hardware encoder:** sends the video without the watermark. `WATERMARK_SOFTWARE=true` in a box's `.env` allows the slow CPU encode.
- [ ] **Extra wait:** decided by the benchmark on a real N100 box (PLAN-014). On a Mac's hardware encoder a 60 s game took 4.2 s. Until then, the watermark stays off in production.
- [ ] **Logo file:** still needed — a transparent PNG, ideally white or light, at least 200 px wide. It's uploaded on the back office's Settings page.

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Approved | bryanken00 | 2026-12-17 | Asked directly: "go with your recommendations, start building it" |
