import { signUploadUrl } from "./file/signedUrl.js";
import { playerAppUrl } from "./clips.js";

/**
 * CR-058 — link previews for shared player-app links (/book/:token, /events/:key,
 * /open-play/:token). Messenger, Facebook, Viber and the like don't run the app's
 * JavaScript; nginx sends only their crawlers to /api/v1/og/… (controllers/v1/og),
 * which answers with a small HTML page carrying Open Graph / Twitter tags.
 *
 * Every value is escaped before it goes into the page. Nothing here names a
 * business ID — only what the public page itself shows.
 */

export const APP_NAME = process.env.APP_NAME || "DGSports";
export const DEFAULT_DESCRIPTION = `${APP_NAME} — find a pickleball court near you, book it and pay online.`;

/**
 * How long a venue logo's link in a preview stays valid: 30 days (a link lives
 * 30–60 days, and stays the same within a window so the crawler's cache keeps
 * it). Messenger and Facebook copy the picture when they first read the page and
 * read the page again about monthly, getting a fresh link then.
 */
export const PREVIEW_IMAGE_TTL_SECONDS = 30 * 24 * 60 * 60;

/** Escape text for HTML content and double-quoted attribute values. */
export const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Stored values come HTML-encoded by the API's input sanitiser ("Smash &amp; Dink");
 * decode the common entities first so they aren't escaped twice.
 */
const decodeEntities = (value) =>
  String(value ?? "")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x2F;/g, "/")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** Plain one-line text, cut to `max` characters. */
export const clip = (value, max) => {
  const text = decodeEntities(value).replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

/** The app's own picture: the 512 px icon (public, never expires). */
export const defaultImageUrl = () => `${playerAppUrl()}/icon-512.png`;

/**
 * A venue logo as an absolute link a crawler can fetch for weeks: a signed link
 * with a 30-day window, on the player app's host (its nginx passes /public/uploads
 * to the API). No logo → the app's icon.
 */
export const previewImageUrl = (logoUrl) => {
  const signed = logoUrl ? signUploadUrl(logoUrl, { ttlSeconds: PREVIEW_IMAGE_TTL_SECONDS }) : null;
  if (!signed || !signed.startsWith("/public/uploads/")) return defaultImageUrl();
  return `${playerAppUrl()}${signed}`;
};

/** The tags with nothing specific: an unknown, turned-off or malformed link. */
export const genericPreview = (url = `${playerAppUrl()}/book`) => ({
  title: APP_NAME,
  description: DEFAULT_DESCRIPTION,
  url,
  image: defaultImageUrl(),
});

/**
 * The preview page. `title`, `description`, `url`, `image` are plain text / URLs;
 * they're escaped here. A person who opens this address gets a link to the page.
 */
export const renderPreviewPage = ({ title, description, url, image }) => {
  const t = escapeHtml(clip(title, 120));
  const d = escapeHtml(clip(description, 300));
  const u = escapeHtml(url);
  const i = escapeHtml(image);
  const site = escapeHtml(APP_NAME);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${t}</title>
<meta name="description" content="${d}">
<link rel="canonical" href="${u}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${site}">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:url" content="${u}">
<meta property="og:image" content="${i}">
<meta property="og:locale" content="en_PH">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<meta name="twitter:image" content="${i}">
</head>
<body>
<h1>${t}</h1>
<p>${d}</p>
<p><a href="${u}">Open in ${site}</a></p>
</body>
</html>
`;
};
