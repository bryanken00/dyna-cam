import { BASE_URL } from "@/constants";

/**
 * The address of a file the API returns as a signed upload link
 * ("/public/uploads/...?expires=…&signature=…") — CR-052, a player's own picture.
 * Use the link exactly as given; a full URL passes through unchanged.
 * @param {string | null | undefined} link
 * @returns {string | null}
 */
export const uploadUri = (link) => {
  if (!link) return null;
  if (/^https?:\/\//.test(link)) return link;
  return `${BASE_URL}${link}`;
};
