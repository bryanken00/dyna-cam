# CR-062 · Highlight reels from a game's saves, with a share card — Checklist

> Request: [request.md](request.md)

## Before starting

- [ ] Approved (see request.md → Approval)
- [ ] Open questions answered (or defaults taken)
- [ ] Load `edge-conventions` (box), `backend-conventions` (API), `frontend-conventions` (game page, reel page)
- [ ] Migration number checked against PLAN-013 / CR-061 (being written in parallel)

## Build

### 1 · API: data and device jobs

- [ ] Migration (next free number): `session_reels` and `session_reel_parts` as in request.md → Impact → Data; business IDs, `status` with `Deleted`, FKs to `recording_sessions`, `venues`, `session_captures`; UNIQUE `reelToken`, UNIQUE (`sessionId`, `number`)
- [ ] `utils/sessionReels.js`: `createReel` (game row locked like `createCapture`; saves by number, Active, `Ready`, on the same box, still on the box; ≤ 3 reels per game; a double tap returns the same reel), `loadReels` (no business IDs), `reelLimits`, refusal codes with player-facing messages; piece settings from env (`REEL_PIECE_SECONDS` 12, `REEL_MAX_SECONDS` 60, `REEL_MAX_SAVES` 5, `REEL_FADE_SECONDS` 0.2)
- [ ] `GET /device/jobs`: also `type: "reel"` jobs (request.md → Impact → Device API) — only to the box whose heartbeat `capabilities` include `"reel"` and that made the reel's saves (`session_videos.deviceId`), once every source is `Ready`; reels sorted before games; an older box's poll unchanged
- [ ] `controllers/v1/device/reels.controller.js`: `making`, `drive-session` (into the game's Drive folder, `sessionFolder`; name "<venue> <court> <date> highlights N.mp4"), `progress`, `drive-done` (read the file back from Drive, share by link — reuse `utils/googleDrive.js` as `game-videos.controller.js` does), `poster` (multipart `image/jpeg` ≤ 1 MB → private upload), `fail` (≤ 255 chars), `box-deleted`; another venue's or a `Deleted` reel → 404
- [ ] `/config`: `keepVideos` adds `{ reelId, keepUntilMs, onDrive }` (no `sessionVideoId`, so older boxes ignore it) and keeps a Pending / Making reel's source saves listed until it is made
- [ ] `jobs/driveCleanup.js`: reels trashed after `REEL_DRIVE_KEEP_DAYS` (30); a deleted reel's Drive file trashed and poster file removed
- [ ] Tests (`back/tests/session-reels.test.js`, `device-reels.test.js`): job only to a `"reel"`-capable box and only the one holding the saves; a box without the capability gets no reel job and its game jobs are unchanged; Drive session → done → Ready; poster type/size refused; `fail` / `box-deleted`; a `Deleted` reel and another venue's reel → 404 and unchanged; keep list entries; Drive cleanup at 30 days

### 2 · API: public routes and the share card

- [ ] `POST /public/sessions/:shareToken/reels { saves }` (own rate limiter), `DELETE …/reels/:number`, `POST …/reels/:number/retry` (Failed only); refused while the game is locked (CR-015), with no working Drive, or with no `"reel"`-capable box
- [ ] `GET /public/sessions/:shareToken` adds `reels` and `canMakeReel`
- [ ] `GET /public/reels/:reelToken`: venue, court, date, rallies, duration, poster (signed link), Drive link while kept, the venue's booking link (`bookingPageUrl`) when it books online; expired → `expired: true`; no business IDs, no player names; unknown → 404
- [ ] `GET /og/reels/:reelToken` in `og.controller.js`: "Highlights at <venue>", "<court> · <date> · <N> rallies · m:ss", poster via `previewImageUrl` (30-day link), else the venue logo, else the app icon; unknown → generic tags, still 200. `renderPreviewPage` takes an optional `card` (`summary_large_image` when the image is the poster)
- [ ] Tests: `public-reels.test.js` (make / double tap / limit / locked / no Drive / delete / retry / reel page fields hide IDs and names), `link-preview.test.js` (reel tags escaped, unknown token generic)

### 3 · Recorder box

- [ ] `config.js`: `CAPABILITY_REEL = "reel"` in `DEVICE_CAPABILITIES` unless `REELS=0`; `REEL_MAX_LOAD` (0.7), `REEL_THREADS` (2); `.env.example` and README
- [ ] `src/reel.js` (pure where possible): `planReel(job, files)` → per piece the window from each kept file's end (`probeFile` durations), layout `stacked` (both cameras) / `single` (blur fill) per piece, audio source (Cam 1, else Cam 2, else `anullsrc`), total ≤ `maxSeconds`; `buildReelArgs` (input-side `-ss`/`-t` per file, `trim`/`setpts`, `scale`+`pad` tiles or blur fill on a small copy, `fade` in/out, `concat` filter, logo overlay via `logoLayout(720)`, `encoderSettings(…, quality "reel")`, `-threads`, `-filter_threads 1`, `+faststart`); `buildPosterArgs` (1200×630 cover crop + logo); `makeReel`
- [ ] `clipper.js`: `QUALITY.reel` (crf 23, 2200k / max 2500k, bufsize 5000k, audio 96k)
- [ ] `ffmpeg.js` / `reel.js`: the reel child at lowest priority (`os.setPriority(pid, 19)`, ignore errors) — never for the recorder or restreams
- [ ] `jobs.js`: `enqueue` takes `type: "reel"` (queue key `reel:<id>`, dedupe), a `reel` lane (`limits.reel = 1`), phases `waiting` → `making` → `uploading` → `finishing` (+ `failing`) persisted; load gate (re-check 30 s, start anyway after 30 min), no start while disk critical; 15 min timeout → `fail` "The recorder box was too busy to make the reel — try again later"; a hardware encoder failing → libx264 once; reel upload goes before game chunks (`clipsFirst`); `recover()` drops any job type it doesn't know (logged)
- [ ] `drive.js`: `sendToDrive` takes the call set (game-video or reel routes); `api.js`: `reelCalls`
- [ ] `videos.js`: store reel files under `reel:<id>`; `reconcile` reads `{ reelId }` entries; a reel being made holds its source saves (not removed by keep time or `/config` until done)
- [ ] `health.js`: `system.pendingReels`
- [ ] Unit tests (`test/reel.test.js`, plus `jobs.test.js`, `drive.test.js` (where `VideoStore` is tested), `config.test.js`): plan for 1/3/5 saves, two cameras / one / a camera missing in one save, no audio, cap at 60 s; argument arrays (no `drawtext`, logo overlay, encoder variants, threads); lane limit and ordering; load gate; timeout → fail; unknown job types ignored on enqueue and dropped on recover; `REELS=0` → no capability; keep-list reel entries; sources held while making
- [ ] `scripts/smoke.js`: after the two whole-game copies, make a 3-piece reel from them (stacked and one-camera) → ffprobe: h264 + aac, 720×1280, ≈ expected length, faststart, all frames; poster 1200×630 JPEG; recorders never restarted; log the encode time

### 4 · Game page, reel page, Admin

- [ ] `front/src/pages/Public/Session/`: under Your saves, **Make a highlight reel** (when `canMakeReel`): a sheet with the saves (checked by default, up to 5), Make; each reel's status (Queued / Making / Sending to Google Drive N% / Ready / failed + Try again), Watch on Google Drive, **Share** (`navigator.share`, else Copy link), Delete; keeps polling while a reel isn't Ready; "On Google Drive until …" for reels
- [ ] `front/src/pages/Public/Reel/` at `/reel/:reelToken` (no login, `routes/index.jsx` beside `/session/`): poster, venue · court · date, Watch on Google Drive, Book a court at <venue>; expired and not-found states; page title
- [ ] Admin → Sessions game drawer: reels with status and failure reason (read only)
- [ ] `docs/cloud-deployment-runbook.md`: CR-058's crawler `map` + `location ~ ^/reel/[A-Za-z0-9_-]+/?$` in the **main app's** server block; check with `curl -A facebookexternalhit/1.1`
- [ ] Box README / `docs/recorder-box-security.md` as needed: `REELS`, `REEL_MAX_LOAD`, `REEL_THREADS`; the rollback note (remove `type: "reel"` entries from `queue.json`)

## Acceptance

- [ ] A finished game with 3 saves → Make a highlight reel → one upright ~36 s video on the game page within a few minutes, a Google Drive link that plays on a phone
- [ ] Two-camera court: both cameras stacked; one-camera court: picture across the middle over a blurred background; venue logo in the corner
- [ ] Court sound, no music, a short fade between saves
- [ ] The reel's file is in the game's folder on the court's Google Drive
- [ ] Share → phone share sheet; the link in Messenger shows the picture, "Highlights at <venue>", court and date (also Facebook's Sharing Debugger)
- [ ] The shared link opens the reel page, not the game's page; nothing there controls the game
- [ ] On the smallest box model in the fleet, with every court recording: no gap in any game's video, the live view keeps playing, no recorder restart while the reel is made
- [ ] A failed reel shows why; Try again works
- [ ] A venue with an un-updated box, or `REELS=0`, shows no Make a highlight reel; the rest of the page is unchanged
- [ ] After 30 days the reel page says the reel has expired and still offers Book a court

## Wrap-up

- [ ] `cd edge && npm run lint && npm test` passes
- [ ] `cd edge && npm run smoke` passes (reel step included)
- [ ] `cd back && npm run lint && npm test` passes
- [ ] `cd front && npm run lint && npm run build` passes
- [ ] Migration applied, or noted as pending for deploy
- [ ] nginx rule for `/reel/` deployed on the main app's host
- [ ] Rolled out to every box; `npm run boxes` shows the new agent version
- [ ] Changelog entry added (`ref: CR-062`)
- [ ] Requester shown the result and signed off
- [ ] `request.md` status set to `Done`
