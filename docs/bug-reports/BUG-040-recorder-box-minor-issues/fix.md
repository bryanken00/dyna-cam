# BUG-040 · Recorder box minor issues — Fix checklist

> Bug: [bug.md](bug.md)

## Confirm

- [ ] Each of the five items reproduced (unit test or log check) and its root cause confirmed in bug.md

## Fix

- [ ] 1 · `sync.js`: keep one timer handle per loop (overwrite instead of push); `stop()` clears those; test that `timers` stays at 2 after many runs
- [ ] 2 · `restream.js`: after a re-sign SIGTERM, SIGKILL the child if it hasn't exited within 5 s (as `stop()` does); test with a fake child that ignores SIGTERM
- [ ] 3 · `util.js` `maskCredentials`: mask up to the last `@` before the host (e.g. `([^\s@]*(?:@[^\s@]*)*)@` scoped to the URL), so passwords with `/`, space or `@` are hidden; tests for each case
- [ ] 4 · `credentials.js`, `config.js`: messages say "the company's enroll key from the back office (Companies → Enroll key)" instead of `RECORDER_ENROLL_KEY`; update `edge/README.md` / `.env.example` wording if they still use the old name
- [ ] 5 · `recorder.js`: save each camera's refusal count and next-allowed time in `DATA_DIR` (atomic write), read on start; `ecosystem.config.cjs`: add `exp_backoff_restart_delay`; test that a restart keeps the slow retry

## Check nothing else broke

- [ ] Searched `edge/src` for other `.push(setTimeout(` patterns
- [ ] A camera that signs in fine after a refusal still resets its count (BUG-002 behaviour)
- [ ] Normal restream stop and stall restart unchanged

## Wrap-up

- [ ] `cd edge && npm run lint && npm test` passes
- [ ] `cd edge && npm run smoke` passes (recorder changed)
- [ ] The steps in bug.md no longer reproduce
- [ ] Changelog entry added (`type: fixed`, `ref: BUG-040`)
- [ ] `bug.md` status set to `Fixed`, Resolution filled
