import { SKILL_LEVELS } from "./venueFacts";

/**
 * PLAN-009 phase C: words for an Open Play session on player pages.
 */

/** "Beginner – Intermediate", "Intermediate and up", "All levels". */
export const levelRange = (min, max) => {
  if (min && max) return min === max ? min : `${min} – ${max}`;
  if (min) return `${min} and up`;
  if (max) return `Up to ${max}`;
  return "All levels";
};

/** Does a player's level fit the session's range? (No level, or no range: yes.) */
export const levelFits = (level, min, max) => {
  if (!level) return true;
  const at = SKILL_LEVELS.indexOf(level);
  if (min && at < SKILL_LEVELS.indexOf(min)) return false;
  if (max && at > SKILL_LEVELS.indexOf(max)) return false;
  return true;
};

// A player-hosted session (hostedFields in open-play.validator.js): at most 64
// players, a fee of 0–10000 pesos with at most 2 decimals
export const MAX_HOSTED_PLAYERS = 64;
const MAX_HOSTED_FEE = 10000;

/** A hosted session's fee → what's wrong with it, or "". */
export const hostedFeeProblem = (fee) => {
  if (!Number.isFinite(fee) || fee < 0) return "Enter the fee as an amount, like 150 — or leave it empty if it's free.";
  if (fee > MAX_HOSTED_FEE) return `The fee can be at most ${MAX_HOSTED_FEE.toLocaleString()} pesos.`;
  // BUG-028: with a tolerance — floating point makes 149.95 * 100 = 14994.999999999998
  if (Math.abs(Math.round(fee * 100) - fee * 100) >= 1e-6) return "Use at most 2 decimals for the fee.";
  return "";
};

/** 0 → "Full", 1 → "1 spot left", 7 → "7 spots left". */
export const spotsText = (left) => (left <= 0 ? "Full" : left === 1 ? "1 spot left" : `${left} spots left`);
