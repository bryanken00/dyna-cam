import { moment } from "./dateUtils.js";

/**
 * CR-026: a video's Google Drive copy is kept this many days after the video
 * was saved (`dateCreated`), then moved to the Drive's trash
 * (jobs/driveCleanup.js) — on its own clock, while the server keeps the video
 * for the venue's days (7 by default). If the server copy expires first, the
 * Drive copy goes with it.
 *
 * The web pages say "2 days" — change them too if this changes.
 */
export const DRIVE_KEEP_DAYS = 2;

const TIMEZONE = process.env.TIMEZONE || "Asia/Manila";

/**
 * CR-065 (standalone): the ranges staff can delete from a court's Drive by
 * hand — videos on the Drive at least this many hours. The court setup page
 * offers the same list.
 */
export const MANUAL_DRIVE_DELETE_HOURS = [24, 48, 72, 168];

/** Manila DATETIME `hours` ago: a copy on the Drive since then or earlier is that old. */
export const hoursAgoLocal = (hours) =>
  moment().tz(TIMEZONE).subtract(hours, "hours").format("YYYY-MM-DD HH:mm:ss");

/** Videos saved at or before this (Manila DATETIME) are past their Drive keep time. */
export const driveKeepCutoff = () =>
  moment().tz(TIMEZONE).subtract(DRIVE_KEEP_DAYS, "days").format("YYYY-MM-DD HH:mm:ss");
