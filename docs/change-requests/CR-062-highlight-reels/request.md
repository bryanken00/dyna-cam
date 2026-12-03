# CR-062 · Highlight reels from a game's saves, with a share card

> **Status:** Requested · **Requested:** 2026-12-03 · **Requested by:** bryanken00, DGSI · **Size:** L
> **Checklist:** [checklist.md](checklist.md) · **Plan:** — (the checklist carries the build, in phases) · **Related:** [PLAN-011](../../plans/PLAN-011-system-review-fixes/plan.md) Backlog #3 (and #12, sharing a highlight to a club), CR-013 / CR-025 / CR-029 (saves), CR-040 + PLAN-005 (videos stay on the box, straight to Google Drive), CR-006 (game files), CR-026 (Drive keep time), CR-028 (game-page controls), CR-058 (link previews), PLAN-002 (two cameras, stacked picture), CR-053 (box under load)

## Requested change

After a game, a player taps **Make a highlight reel** on the game's page. The venue's recorder box
joins the game's saves into **one short video** (about a minute, upright for phones, with the
venue's logo), sends it to the court's Google Drive like every other video, and the page shows it
with a **Share** button.

The shared link has its **own page** and a **share card**: posted on Messenger or Facebook it shows
a picture from the game, the venue's name and "Highlights", not a bare Google Drive link. The page
plays the reel from Google Drive and offers "Book a court at <venue>".

## Today

- During a game, players **save** stretches of it from the game's page or the courtside device
  ("Save the last 2 minutes", or a stretch picked with two handles — CR-013, CR-025, CR-029). Each
  save is at least a minute long, up to 5 per game by default. The box copies each save as-is (no editing) and
  sends it to the court's Google Drive; the page lists them as "Save 1 · 8:00 – 10:00", each an
  "Open in Google Drive" link.
- There is nothing that puts the saves together. A player who wants to post their best rallies
  downloads several one-to-four-minute files and edits them on their phone.
- The only link to a game is the **game's own link**, and anyone holding it can end the game,
  delete saves and start a stream (CR-028) — not something to post publicly.
- A Google Drive link posted on Messenger shows Google's plain file card. Link previews (CR-058)
  exist only for booking links, tournaments and Open Play.
- Videos on Google Drive go to the Drive's trash **2 days** after the game (CR-026); the box keeps
  its own copy for the venue's keep time (7 days by default).
- The box no longer edits video at all: since the 60-second clips were retired (CR-027) it only
  copies footage. The clip editor (logo, two cameras stacked, hardware encoders) is still in the
  box, unused.

## Why

"The product's clearest edge over a plain booking app" (PLAN-011 Backlog #3). A booking app gets a
court booked; DGSports films the game. A one-minute reel that looks good in a Messenger group is
what players show their friends, and every share carries the venue's logo and a "Book a court"
link — free marketing for the venue and for DGSports.

## Scope

**In**

- **Make a highlight reel** on the game's page, once at least one save is on Google Drive: the
  player picks which saves (all by default, up to 5) and taps Make.
- The box takes the **last 12 seconds of each save** (where the rally that made someone tap Save
  is), in game order, joins them with a short fade, adds the venue's logo, and makes one upright
  (9:16) video of at most 60 seconds with the court's own sound. A two-camera court shows both
  cameras, one above the other; a one-camera court shows its picture across the middle over a
  blurred copy of itself.
- The reel goes to the **same court Google Drive**, into the game's folder, as its own file. The
  player gets it as a Google Drive link, like every video. Nothing is stored in the cloud but one
  still picture for the share card.
- Progress on the game page: Queued → Making → Sending to Google Drive N% → Ready, or a reason it
  failed with **Try again**. Up to 3 reels per game; deleting one frees a slot.
- A **reel page** with its own link (not the game's link): the picture, venue, court and date,
  **Watch on Google Drive**, and **Book a court at <venue>** when the venue books online. No player
  names. Once the reel has expired it says so and keeps the booking link.
- A **share card** for that link: Messenger, Facebook, Viber and the like show the picture (a frame
  from the reel with the venue's logo, made by the box), "Highlights at <venue>" and the court and
  date.
- **Share** on the game page: the phone's share sheet, or Copy link.
- Reels stay on Google Drive longer than whole games (30 days instead of 2), since they're small
  and meant to be shared.
- Staff see a game's reels and their status in Admin → Sessions (read only).
- A venue whose box is too weak can turn reels off on that box.

**Out**

- Music (licensing — see Open questions), titles, captions, an end card with text.
- Choosing which part of each save goes in (trim handles per save). Each save gives its last 12 s.
- Making a reel automatically when the game ends.
- Make a reel from the courtside device in the DGSports app (`app/`), or in the player app's Play
  tab — both open the game's page today.
- Posting a reel to a club or a community feed (PLAN-011 Backlog #12).
- Charging for reels (see Open questions).
- Playing the reel inside the reel page (an embedded Google Drive player).
- Reels for the whole game without saves (e.g. picking moments automatically).

## Acceptance criteria

Plain statements the requester can check themselves in the app:

- On a finished game with 3 saves, **Make a highlight reel** gives one upright video of about 36
  seconds on the game's page within a few minutes, as a Google Drive link that plays on a phone.
- On a two-camera court the reel shows both cameras, one above the other; on a one-camera court the
  picture fills the width over a blurred background. The venue's logo is in the corner.
- The reel has the court's sound, no music, and a short fade between saves.
- The reel's file is in the game's folder on the court's Google Drive.
- **Share** opens the phone's share sheet; pasting the link into Messenger shows a picture from the
  game, "Highlights at <venue>", and the court and date.
- Opening the shared link shows the reel page — not the game's page — with Watch on Google Drive
  and Book a court. Nothing on it can end the game, delete a save or start a stream.
- While a reel is being made, recording on every court of that venue carries on: no gap in any
  game's video and the live view keeps playing.
- A game with a failed reel shows why, and **Try again** works.
- A venue whose recorder box hasn't been updated, or has reels turned off, doesn't show Make a
  highlight reel; nothing else on the page changes.
- After 30 days the reel page says the reel has expired and still offers Book a court.

## Impact

| Area | Detail |
| --- | --- |
| Screens | Game page `front/src/pages/Public/Session/` (Make a highlight reel sheet, reel status, Share, Delete); new reel page `/reel/:reelToken` in `front/` (beside `/session/` and `/clip/`, on `APP_URL`); Admin → Sessions game drawer (reels, read only). No `app/` or `web-app/` change. |
| Data | **Migration** (next free number at build time — PLAN-012 and CR-061 are being written in parallel): `session_reels` (`reelId`, `reelToken` UNIQUE from `randomToken()`, `sessionId`, `venueId`, `number`, `status` Pending / Making / Uploading / Ready / Failed / Deleted, `deviceId`, `layout`, `durationSeconds`, `sizeBytes`, `uploadedBytes`, the Drive columns `session_videos` has (`driveStatus`, `driveUrl`, `driveError`, file ID), `posterPath`, `failureReason`, `boxKeepUntil`, `boxDeletedAt`, `driveKeepUntil`, timestamps) and `session_reel_parts` (`reelId`, `captureId`, `position`). `session_videos` is **not** reused for reels: every whole-game rule filters on `captureId IS NULL`, and a third kind of row there would leak into counts, settling and upload %. |
| Device API | New job `{ type: "reel", reelId, sessionId, courtId, pieces: [{ position, sources: [{ sessionVideoId, camera }], seconds }], size: { width: 720, height: 1280 }, maxSeconds: 60, fadeSeconds: 0.2, delivery: "drive" }` from `GET /device/jobs`, beside `type: "game"`. Sent **only** to the box that made the saves (`session_videos.deviceId`) **and** whose heartbeat `capabilities` include `"reel"`, and only once every chosen save is `Ready` on that box. New routes `/device/reels/:reelId/{making,drive-session,progress,drive-done,poster,fail,box-deleted}` mirroring `/game-videos/:id/…` (same Drive session, file check and share-by-link in `utils/googleDrive.js`). `/config` `keepVideos` gains entries `{ reelId, keepUntilMs, onDrive }` for the reel file, and keeps the reel's source saves listed while it is Pending / Making. |
| Older boxes | Safe: an older box's `JobRunner.enqueue` ignores any job that isn't `game` and has no `clipId` (`edge/src/jobs.js`), its `VideoStore.reconcile` ignores `keepVideos` entries without `sessionVideoId`, and the API never sends it a reel job anyway (no `"reel"` capability). The game page hides the button when no box at the venue reports `"reel"`. Rolling **back** a box after it has reels queued: its `queue.json` may hold `type: "reel"` entries the old code would treat as clips — the rollback runbook line removes them (see Risks). |
| Recorder box | **Box release needed at every venue** before reels work there. `edge/src/reel.js` (new): `planReel` (pure: per piece, the window from each kept save file's end, stacked / one camera / blur-fill, audio source), `buildReelArgs`, `buildPosterArgs`, `makeReel`. Reuses `clipper.js` `encoderSettings`, `logoLayout`, `detectEncoder` and the hardware-encoder fallback; a new `QUALITY.reel` (crf 23 / max 2500k, audio 96k → ≤ ~20 MB per 60 s). `jobs.js`: a `reel` lane (limit 1); `drive.js` `sendToDrive` takes the call set (game or reel); `videos.js` keeps reel files (`reel:<id>`) and holds a reel's source saves while it is made; `config.js`: `"reel"` in `DEVICE_CAPABILITIES` unless `REELS=0`, plus `REEL_MAX_LOAD`, `REEL_THREADS`; heartbeat `system.pendingReels`. |
| Box CPU | Recording, the live view and venue/player restreams come first. The reel ffmpeg runs at the **lowest OS priority** (`os.setPriority(pid, 19)`; Windows: idle class), with `-threads REEL_THREADS` (2) and `-filter_threads 1`, one reel at a time, on the box's hardware encoder when it has a working one (QSV / VAAPI / VideoToolbox — same detection and libx264 fallback as clips). It doesn't start while the disk is critical (CR-053) or while the 1-minute load is above `REEL_MAX_LOAD` × CPUs (default 0.7) — re-checked every 30 s; after 30 min of waiting it starts anyway at lowest priority. Timeout 15 min → `fail` "The recorder box was too busy to make the reel — try again later". 720×1280 (not 1080×1920) keeps the encode ~2.25× cheaper. Its Drive upload goes before game-video chunks (like clips did, `clipsFirst`); it's small. |
| ffmpeg rules kept | The ring buffer is never touched (reels read the **kept save files** in `DATA_DIR/videos/`, not the buffer); game videos and saves stay stream-copied; the reel is a separate encoded file with the logo as an image overlay (no `drawtext`); argument arrays only; no new runtime dependency (`os.setPriority` is Node's own). Each piece is read with input-side `-ss`/`-t` on a plain mp4 (accurate when encoding — the concat-demuxer seeking problem doesn't apply), trimmed, faded, scaled, `concat` filter → one encode. Two cameras of a piece line up on their **end** (both save files end at the same moment, `-t` cut). A piece with no audio gets `anullsrc`; a camera missing from a save → that piece is one camera. |
| Share card | The box makes `poster.jpg` (1200×630: a frame from the middle of the first piece, scaled to cover and cropped, the venue logo bottom-right) and sends it like a camera preview (`POST /device/reels/:reelId/poster`, `image/jpeg`, ≤ 1 MB). Stored as a private upload, returned only as a signed link (`signUploadUrl`; `previewImageUrl` for the 30-day crawler link). New `GET /api/v1/og/reels/:reelToken` (CR-058's `og.controller.js` + `linkPreview.js`; `renderPreviewPage` gains an optional `twitter:card` `summary_large_image`): "Highlights at <venue>", "<court> · <date> · <N> rallies · 0:36", the poster, else the venue logo. nginx: the main app's server block gets CR-058's crawler `map` + a `location ~ ^/reel/…` rule (runbook §link previews). |
| Public API | `POST /public/sessions/:shareToken/reels { saves: [numbers] }` (rate-limited; refused while the game is locked — CR-015 — or the court has no working Drive), `DELETE /public/sessions/:shareToken/reels/:number`, `POST …/reels/:number/retry`; the game page's `GET /public/sessions/:shareToken` adds `reels: [{ number, status, percent, durationSeconds, driveUrl, shareUrl, failureReason }]` and `canMakeReel`. `GET /public/reels/:reelToken` for the reel page: venue, court, date, poster link, Drive link while kept, booking link — no business IDs, no player names. |
| Google Drive | The reel goes into the game's folder (`driveFolders.js` `sessionFolder`), shared by link like the saves. `jobs/driveCleanup.js` trashes it after `REEL_DRIVE_KEEP_DAYS` (30) instead of CR-026's 2 days; a deleted reel is trashed at once and its poster removed. The game page's "2 days" texts stay for games and saves; reels say "30 days". |
| Permissions | None new. Making, deleting and retrying a reel works like saves: anyone holding the game's link (CR-028). Admin → Sessions shows reels under the permission Sessions already uses (`clips` read). |
| Existing users | Nothing changes for existing games or saves. A new button appears on game pages at venues whose box is updated. Not a breaking change (`minor`). |
| Size | L (4–5 days): a new box module and lane with unit tests and a smoke run, a migration, device + public + og routes with tests, the game page and a new reel page, nginx and runbook. No `app/` build. |

## Risks

- **Small venue PCs.** Encoding while 4–12 cameras record. Mitigated by lowest priority, a thread
  cap, the load gate, one reel at a time, 720p output and hardware encoders; the acceptance check
  runs on the smallest box model in the fleet. `REELS=0` turns it off on a box that can't keep up.
- **Source saves gone.** A reel reads the saves kept on the box; once the venue's keep time is
  over (or disk-critical removal, CR-053) they are gone. The button only offers saves still on the
  box, and the box holds a reel's sources while it is made.
- **Venues with two boxes.** Saves made by different boxes can't be joined; the reel job goes to
  the box that made them, and saves from another box aren't offered.
- **Public link.** The reel page is public to anyone holding its link, as the Google Drive file
  already is. It shows no names; the poster is a frame of the players. Deleting the reel removes
  the poster and trashes the Drive file.
- **Box rollback.** An older box restarted on a `queue.json` holding reel entries could loop on
  them as broken clips. The box runbook's rollback step removes `type: "reel"` entries; from this
  release on, `recover()` drops any job type it doesn't know.
- **The 30-day Drive keep** uses the venue's own Google Drive storage (a 60 s reel is ~20 MB; 3 per
  game at most).

## Open questions

Each has a recommended default; an answer of "default" takes it.

- [ ] **Upright or wide?** Default: **upright 9:16, 720×1280** — Messenger, Facebook Reels and Stories
  are watched on phones; two cameras stacked fill it naturally; one camera sits across the middle
  over a blurred copy of itself (cheap: the blur is done on a small copy). Wide 16:9 is a later
  option.
- [ ] **Music?** Default: **none, the court's own sound** — licensed music costs money per use, and
  Facebook mutes or blocks reels with copyrighted songs. Players can add music in Messenger /
  Facebook's own editor.
- [ ] **Made automatically when the game ends, or on request?** Default: **on request** — an encode
  nobody watches costs the box CPU while other courts record. Automatic can be a venue setting later.
- [ ] **Free or paid?** Default: **free, part of the game** (players pay online only, CR-046; there's
  nothing to pay at the court). Revisit with subscription billing (PLAN-011 Backlog #1) as a
  per-venue plan feature, not a per-player charge.
- [ ] **How long is it kept?** Default: **30 days on Google Drive** (games and saves: 2 days, CR-026)
  and the **venue's keep time on the box** (as saves).
- [ ] **How many saves, how much of each?** Default: **up to 5 saves, the last 12 s of each, at most
  60 s**. These come from the API in each job, so they can change without a box release.
- [ ] **Transitions?** Default: **a 0.2 s fade through black and an audio fade at each cut** — cheap
  in the same encode. No cross-dissolves.
- [ ] **Reels per game?** Default: **3**; deleting one frees a slot.
- [ ] **Where does the reel page live?** Default: **`front/` at `/reel/:reelToken`**, with the game
  and clip pages on `APP_URL` (CLAUDE.md: game, clip, stream and TV board pages stay there). The
  alternative is `web-app/`.
- [ ] **Play inside the reel page?** Default: **no — a poster and Watch on Google Drive**. An embedded
  Drive player needs a CSP `frame-src` change and plays worse on phones than the Drive app.
- [ ] **Turning reels off.** Default: **per box, `REELS=0` in its `.env`** (no Admin setting). A venue
  setting in Admin can follow if venues ask.
- [ ] **Branding.** Default: **the venue's logo only**, bottom-right as on clips. A DGSports mark or
  an end card needs a picture the API makes (the box can't draw text) — later.

## Approval

| Decision | By | Date | Notes |
| --- | --- | --- | --- |
| Pending | — | — | — |
