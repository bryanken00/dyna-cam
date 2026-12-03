import { z } from "zod";

/**
 * CR-058: /og/… — the link-preview pages crawlers get (controllers/v1/og/).
 *
 * A token that isn't shaped like one of ours (utils/crypto/tokens.js, base64url) becomes
 * `null` instead of a 400: the page still answers 200 with the generic tags, so a crawler
 * can't tell a malformed link from an unknown one. Anything longer than 128 characters is
 * refused outright (nothing real is that long).
 */
const linkToken = z
  .string()
  .max(128)
  .transform((value) => (/^[A-Za-z0-9_-]{16,64}$/.test(value) ? value : null));

// /og/book/:bookingToken
export const ogBookParamsSchema = z.object({ bookingToken: linkToken });
// /og/events/:publicToken
export const ogEventParamsSchema = z.object({ publicToken: linkToken });
// /og/open-play/:playToken
export const ogOpenPlayParamsSchema = z.object({ playToken: linkToken });
