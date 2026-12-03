/**
 * CR-053: the box's clock against the API's. Game and clip windows come in
 * server time (`requestedAtMs`, `windowStartMs`/`windowEndMs`), but segments
 * are timed by this box's clock (file mtimes). With the offset measured by
 * sync.js (server − box, from /config and every heartbeat reply):
 *
 * - |offset| ≤ 2 s: nothing to do (within what timing can tell anyway);
 * - 2 s < |offset| ≤ 30 s: the window is moved onto the box's clock
 *   (box time = server time − offset), and the game's gaps moved back;
 * - |offset| > 30 s: the box refuses to cut — something is badly wrong (no
 *   NTP, a dead RTC battery) and a "corrected" window could be the wrong game.
 *   The job fails with a reason staff can act on, the log says so, and the
 *   heartbeat's `clockStatus` is "refused" (the Dashboard shows it).
 */

/** Below this, a measured offset is left alone. */
export const CLOCK_CORRECT_MIN_MS = 2000;
/** Above this, games and clips are refused instead of corrected. */
export const CLOCK_REFUSE_MS = 30_000;

/** "12.3s behind" / "45.0s ahead of" (server − box: positive = box behind). */
const describe = (offsetMs) =>
  `${(Math.abs(offsetMs) / 1000).toFixed(1)}s ${offsetMs > 0 ? "behind" : "ahead of"} the server`;

/**
 * What to do about the measured offset:
 * { status: "ok" | "corrected" | "refused", shiftMs, reason? }. `shiftMs` is
 * what to subtract from a server time to get the box's time (0 unless corrected).
 * An unknown offset (no reply with serverTime yet) is "ok".
 */
export function clockCorrection(offsetMs) {
  if (!Number.isFinite(offsetMs) || Math.abs(offsetMs) <= CLOCK_CORRECT_MIN_MS) {
    return { status: "ok", shiftMs: 0 };
  }
  if (Math.abs(offsetMs) > CLOCK_REFUSE_MS) {
    return {
      status: "refused",
      shiftMs: 0,
      reason:
        `The recorder box's clock is ${describe(offsetMs)} — fix its time ` +
        "(NTP: chronyc tracking), then press Retry",
    };
  }
  return { status: "corrected", shiftMs: Math.round(offsetMs) };
}

/** A clip job with `requestedAtMs` moved onto the box's clock. */
export const clipOnBoxClock = (entry, shiftMs) =>
  shiftMs ? { ...entry, requestedAtMs: entry.requestedAtMs - shiftMs } : entry;

/** A game job with its window moved onto the box's clock. */
export const gameOnBoxClock = (entry, shiftMs) =>
  shiftMs
    ? {
        ...entry,
        windowStartMs: entry.windowStartMs - shiftMs,
        windowEndMs: entry.windowEndMs - shiftMs,
      }
    : entry;

/** Gaps found on the box's clock, back in server time for the API. */
export const gapsToServerClock = (gaps, shiftMs) =>
  shiftMs
    ? gaps.map((gap) => ({ startMs: gap.startMs + shiftMs, endMs: gap.endMs + shiftMs }))
    : gaps;

/** For log lines: "box clock 12.3s behind the server". */
export const clockText = (offsetMs) => `box clock ${describe(offsetMs)}`;
