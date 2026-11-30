/** Up to two initials from a player's name ("Juan dela Cruz" → "JD"), "?" when there's none. */
export const initials = (name = "") =>
  (name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("") || "?";
