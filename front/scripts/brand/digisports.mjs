/**
 * CR-063: the DiGiSports Cam brand — its colours and the camera mark.
 *
 * The logo itself is the supplied artwork (digisports-cam-supplied.png, 1536×1024):
 * "DiGi" in navy, "Sports" in red with a play button in the "o", a navy "cam" tag,
 * and a navy camera outline with a red swirl. brand-icons.mjs cuts it out of its
 * white background for the website.
 *
 * The full logo can't be read at 16–48 px, so the Windows icon (installer, shortcuts)
 * uses a **camera mark** drawn from it: the camera body, a red lens ring and a play
 * button in the lens, in a 100 × 100 box sampled into PNG pixels. The website's icons
 * are the whole logo (brand-icons.mjs).
 *
 * Plain Node, no dependencies.
 */

export const COLORS = Object.freeze({
  navy: "#021E46", // measured off the supplied logo
  red: "#CE0A08", // measured off the supplied logo
  redOnDark: "#E0201C", // the red lifted to 3:1 against the navy (logo on dark)
  white: "#FFFFFF",
});

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const RGB = Object.freeze(Object.fromEntries(Object.entries(COLORS).map(([k, v]) => [k, hex(v)])));

/** The mark's shapes, in its 100 × 100 box. */
export const MARK = Object.freeze({
  body: { x: 10, y: 31, w: 80, h: 50, r: 12 }, // the camera body
  hump: { x: 28, y: 20, w: 28, h: 16, r: 5 }, // the viewfinder on top
  lens: { cx: 50, cy: 56, outer: 21, ring: 6 }, // the red ring
  play: [
    [44, 46.5],
    [44, 65.5],
    [60.5, 56],
  ], // the play button in the lens
  // The mark's own extent (body + hump), for tight crops
  extent: { x: 10, y: 20, w: 80, h: 61 },
});

/**
 * Colour sets: `body` (camera), `ring` (lens ring), `inner` (inside the lens), `play`.
 * light: on a light page · dark: on a dark page · tile: white on the navy tile.
 */
export const VARIANTS = Object.freeze({
  light: { body: COLORS.navy, ring: COLORS.red, inner: COLORS.white, play: COLORS.navy },
  dark: { body: COLORS.white, ring: COLORS.redOnDark, inner: COLORS.navy, play: COLORS.white },
  tile: { body: COLORS.white, ring: COLORS.red, inner: COLORS.navy, play: COLORS.white },
  mono: { body: "#000000", ring: "#000000", inner: null, play: "#000000" },
});

/* ------------------------------------------------------------- sampling */

const inRoundRect = (x, y, { x: rx, y: ry, w, h, r }) => {
  if (x < rx || x > rx + w || y < ry || y > ry + h) return false;
  const cx = Math.min(Math.max(x, rx + r), rx + w - r);
  const cy = Math.min(Math.max(y, ry + r), ry + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

const inTriangle = (x, y, [[ax, ay], [bx, by], [cx, cy]]) => {
  const s = (px, py, qx, qy, rx, ry) => (px - rx) * (qy - ry) - (qx - rx) * (py - ry);
  const d1 = s(x, y, ax, ay, bx, by);
  const d2 = s(x, y, bx, by, cx, cy);
  const d3 = s(x, y, cx, cy, ax, ay);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
};

/**
 * The mark's colour at (x, y) in its 100 × 100 box, as a hex string, or null where
 * it's empty. `colors` is one of VARIANTS.
 */
export function paintMark(x, y, colors) {
  const { lens } = MARK;
  const d = Math.hypot(x - lens.cx, y - lens.cy);
  if (d <= lens.outer - lens.ring) {
    if (inTriangle(x, y, MARK.play)) return colors.play;
    return colors.inner;
  }
  if (d <= lens.outer) return colors.ring;
  if (inRoundRect(x, y, MARK.body) || inRoundRect(x, y, MARK.hump)) return colors.body;
  return null;
}
