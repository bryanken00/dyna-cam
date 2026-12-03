# BUG-040 · Recorder box minor issues — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [x] Each of the five items reproduced (unit test or log check) and its root cause confirmed in bug.md

## Fix

- [x] 1 · `sync.js`: `timers` is a Map with one handle per loop, replaced on each run; `stop()` clears them; `test/sync.test.js` runs the loops ~300 times and still has 2
- [x] 2 · `restream.js`: after a re-sign SIGTERM, SIGKILL if the child hasn't exited within 5 s; test with a fake child that ignores SIGTERM
- [x] 3 · `util.js` `maskCredentials`: an rtsp userinfo runs to its last `@` (passwords with `/` or `@`); `registerUrlPassword` registers each camera's password (raw and decoded) when a recorder starts, so one with a space is masked too; other URLs still stop at the first `/`; tests for each case
- [x] 4 · `credentials.js`, `config.js`: messages name "the company's enroll key (back office → Companies → the company → Enroll key)" instead of `RECORDER_ENROLL_KEY`; the 403 message no longer says enrolment is "turned off" (the API has no such switch now); `edge/README.md` and `.env.example` already used the new wording
- [x] 5 · `recorder.js`: each camera's refusal count, next-allowed time and message saved in its buffer folder (`refusals.json`, atomic, tied to a hash of the camera address), read on start; a good run deletes it; `ecosystem.config.cjs`: `exp_backoff_restart_delay: 5000` instead of a flat `restart_delay`; tests that a restart keeps the slow retry and a new address starts over

## Check nothing else broke

- [x] Searched `edge/src` for other `.push(setTimeout(` patterns — none
- [x] A camera that signs in fine after a refusal still resets its count (BUG-002 behaviour) and now deletes the saved file (test)
- [x] Normal restream stop and stall restart unchanged (existing restream tests; smoke restreams)

## Wrap-up

- [x] `cd edge && npm run lint && npm test` passes
- [x] `cd edge && npm run smoke` passes (recorder changed)
- [x] The steps in bug.md no longer reproduce
- [x] Changelog: unreleased, so a Dev-notes line in `2026-11-25-secure-recorder-box.md` (CR-044)
- [x] `bug.md` status set to `Fixed`, Resolution filled
