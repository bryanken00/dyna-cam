/**
 * CR-063: writes every web logo and icon file of the DiGiSports Cam brand.
 *
 * From the supplied logo (scripts/brand/digisports-cam-supplied.png, on white):
 *   public/brand/logo.png          the logo, cut out of its white — navy and red, for light pages
 *   public/brand/logo-on-dark.png  the same with the navy turned white (dark theme, navy bands)
 *   public/favicon-32.png, favicon-64.png, apple-touch-icon.png, icon-192/512.png,
 *   icon-maskable-192/512.png      the whole logo on a white tile (the owner chose the logo
 *                                  itself over a drawn mark, 2026-12-05)
 *
 * From the camera mark (scripts/brand/digisports.mjs):
 *   public/brand/app.ico (16–256 px; the Windows installer's and shortcuts' icon, PLAN-011),
 *   where the whole logo can't be read
 *
 * Run it after changing either source:  node scripts/brand-icons.mjs  (from front/)
 * Plain Node, no dependencies: PNGs are decoded and encoded here with zlib.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

import { RGB, VARIANTS, MARK, paintMark } from "./brand/digisports.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, "..", "public");
const SOURCE = path.join(HERE, "brand", "digisports-cam-supplied.png");

const write = (rel, data) => {
  const file = path.join(PUBLIC, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  console.log("wrote", rel, `(${Math.round(data.length / 1024)} KB)`);
};

/* ------------------------------------------------------------ PNG codec */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

/** RGBA pixels (width × height × 4) → PNG bytes. */
const encodePng = (width, height, rgba) => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

/** PNG bytes → { width, height, rgba }. 8-bit RGB or RGBA, not interlaced (the supplied logo). */
const decodePng = (buf) => {
  let pos = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("latin1", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) throw new Error("Only 8-bit, non-interlaced PNGs");
      channels = { 2: 3, 6: 4 }[data[9]];
      if (!channels) throw new Error("Only RGB or RGBA PNGs");
    } else if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const px = Buffer.alloc(stride * height);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? px[y * stride + x - channels] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? px[(y - 1) * stride + x - channels] : 0;
      const v = raw[line + x];
      px[y * stride + x] = [v, v + a, v + b, v + ((a + b) >> 1), v + paeth(a, b, c)][filter] & 0xff;
    }
  }
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba[i * 4] = px[i * channels];
    rgba[i * 4 + 1] = px[i * channels + 1];
    rgba[i * 4 + 2] = px[i * channels + 2];
    rgba[i * 4 + 3] = channels === 4 ? px[i * channels + 3] : 255;
  }
  return { width, height, rgba };
};

/* ------------------------------------------------- the logo, from the PNG */

/**
 * The supplied logo on white → transparent: "colour to alpha" against white (each
 * pixel's alpha is how far it is from white, its colour what it would be at full
 * strength), so the antialiased edges stay smooth on any background. Then trimmed
 * to the drawing with a small margin.
 */
/** 0 = navy … 1 = red, from how much the red channel stands out. */
const redness = (r, g, b) => Math.min(1, Math.max(0, (r - Math.max(g, b) - 30) / 120));

const cutOut = ({ width, height, rgba }) => {
  const out = Buffer.alloc(rgba.length);
  let x0 = width;
  let y0 = height;
  let x1 = 0;
  let y1 = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
      let a = Math.max(255 - r, 255 - g, 255 - b) / 255;
      if (a < 0.06) a = 0; // the off-white of the paper
      if (a > 0) {
        // The artwork has two inks: snap to the exact navy or red (mixed by how red the
        // pixel is), which drops the source's colour noise and keeps the PNG small
        const t = redness(255 - (255 - r) / a, 255 - (255 - g) / a, 255 - (255 - b) / a);
        for (let k = 0; k < 3; k += 1) out[i + k] = Math.round(RGB.navy[k] + (RGB.red[k] - RGB.navy[k]) * t);
        out[i + 3] = Math.round(a * 255);
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
  }
  const pad = Math.round((y1 - y0) * 0.03);
  return crop({ width, height, rgba: out }, x0 - pad, y0 - pad, x1 - x0 + 1 + 2 * pad, y1 - y0 + 1 + 2 * pad);
};

const crop = (img, cx, cy, w, h) => {
  const rgba = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const sx = cx + x;
      const sy = cy + y;
      if (sx < 0 || sy < 0 || sx >= img.width || sy >= img.height) continue;
      img.rgba.copy(rgba, (y * w + x) * 4, (sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4);
    }
  }
  return { width: w, height: h, rgba };
};

/** Area-average downscale to `width`, in premultiplied alpha (no dark fringes). */
const resize = (img, width) => {
  const height = Math.round((img.height * width) / img.width);
  const fx = img.width / width;
  const fy = img.height / height;
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let R = 0;
      let G = 0;
      let B = 0;
      let A = 0;
      let W = 0;
      for (let sy = Math.floor(y * fy); sy < Math.min(img.height, Math.ceil((y + 1) * fy)); sy += 1) {
        const wy = Math.min(sy + 1, (y + 1) * fy) - Math.max(sy, y * fy);
        for (let sx = Math.floor(x * fx); sx < Math.min(img.width, Math.ceil((x + 1) * fx)); sx += 1) {
          const w = wy * (Math.min(sx + 1, (x + 1) * fx) - Math.max(sx, x * fx));
          const i = (sy * img.width + sx) * 4;
          const a = img.rgba[i + 3] / 255;
          R += img.rgba[i] * a * w;
          G += img.rgba[i + 1] * a * w;
          B += img.rgba[i + 2] * a * w;
          A += a * w;
          W += w;
        }
      }
      const o = (y * width + x) * 4;
      if (A > 0) {
        rgba[o] = Math.round(R / A);
        rgba[o + 1] = Math.round(G / A);
        rgba[o + 2] = Math.round(B / A);
      }
      rgba[o + 3] = Math.round((A / W) * 255);
    }
  }
  return { width, height, rgba };
};

/**
 * The logo for dark backgrounds: the navy turns white and the red lifts to
 * redOnDark (the logo red is under 3:1 on navy). How red a pixel is decides the
 * mix, so the edges between the two stay smooth.
 */
const onDark = (img) => {
  const rgba = Buffer.from(img.rgba);
  const [rr, rg, rb] = RGB.redOnDark;
  for (let i = 0; i < rgba.length; i += 4) {
    if (!rgba[i + 3]) continue;
    const t = redness(rgba[i], rgba[i + 1], rgba[i + 2]);
    rgba[i] = Math.round(255 + (rr - 255) * t);
    rgba[i + 1] = Math.round(255 + (rg - 255) * t);
    rgba[i + 2] = Math.round(255 + (rb - 255) * t);
  }
  return { ...img, rgba };
};

const LOGO_WIDTH = 960; // sharp at 3× for the sidebar, 2× for the splash (300 px)
const full = cutOut(decodePng(fs.readFileSync(SOURCE)));
const logo = resize(full, LOGO_WIDTH);
write("brand/logo.png", encodePng(logo.width, logo.height, logo.rgba));
const dark = onDark(logo);
write("brand/logo-on-dark.png", encodePng(dark.width, dark.height, dark.rgba));
console.log(`  logo ratio ${(logo.width / logo.height).toFixed(4)} (BrandLogo.jsx RATIO)`);

/* ------------------------------------------------------------- the mark */

/* ----------------------------------------- web icons, from the logo itself */

/**
 * A square icon of the whole logo (the owner's choice, 2026-12-05): the logo `width` of
 * the square wide, centred on a white tile (the logo is drawn for white) with corners
 * of `radius` (fraction of the size; 0 = full bleed). 4×4 samples on the tile's edge.
 */
const logoIcon = (size, { width = 0.92, radius = 0 } = {}) => {
  const rgba = Buffer.alloc(size * size * 4);
  const r = radius * size;
  const S = 4;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let inside = 0;
      for (let sy = 0; sy < S; sy += 1) {
        for (let sx = 0; sx < S; sx += 1) {
          const u = px + (sx + 0.5) / S;
          const v = py + (sy + 0.5) / S;
          const qx = Math.min(Math.max(u, r), size - r);
          const qy = Math.min(Math.max(v, r), size - r);
          if (r === 0 || Math.hypot(u - qx, v - qy) <= r) inside += 1;
        }
      }
      const i = (py * size + px) * 4;
      rgba.fill(255, i, i + 3);
      rgba[i + 3] = Math.round((inside / (S * S)) * 255);
    }
  }
  const art = resize(full, Math.round(size * width));
  const ox = Math.round((size - art.width) / 2);
  const oy = Math.round((size - art.height) / 2);
  for (let y = 0; y < art.height; y += 1) {
    for (let x = 0; x < art.width; x += 1) {
      const s4 = (y * art.width + x) * 4;
      const d4 = ((oy + y) * size + ox + x) * 4;
      const a = art.rgba[s4 + 3] / 255;
      for (let k = 0; k < 3; k += 1) rgba[d4 + k] = Math.round(art.rgba[s4 + k] * a + rgba[d4 + k] * (1 - a));
    }
  }
  return encodePng(size, size, rgba);
};

// Tabs: a white tile, so the navy reads on a dark tab bar too
write("favicon-32.png", logoIcon(32, { width: 0.96, radius: 0.18 }));
write("favicon-64.png", logoIcon(64, { width: 0.94, radius: 0.18 }));
write("apple-touch-icon.png", logoIcon(180, { width: 0.88 })); // iOS rounds it itself
write("icon-192.png", logoIcon(192, { width: 0.86, radius: 0.22 }));
write("icon-512.png", logoIcon(512, { width: 0.86, radius: 0.22 }));
// Maskable: full bleed, the logo inside the safe circle (80% of the tile)
write("icon-maskable-192.png", logoIcon(192, { width: 0.76 }));
write("icon-maskable-512.png", logoIcon(512, { width: 0.76 }));

/* ------------------------------------- the camera mark (Windows icon only) */

const { x: ex, y: ey, w: ew, h: eh } = MARK.extent;

const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/**
 * A square icon sampled from paintMark(): the mark `scale` of the tile wide, centred on
 * its extent, on the navy tile with corners of `radius` (in 100ths; 0 = full bleed) —
 * or, with `variant` light/dark, on nothing. 4×4 samples a pixel.
 */
const iconPng = (size, { scale = 0.8, radius = 22, variant = "tile" } = {}) => {
  const S = 4;
  const colors = VARIANTS[variant];
  const tile = variant === "tile" ? RGB.navy : null;
  const cx = ex + ew / 2;
  const cy = ey + eh / 2;
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let R = 0;
      let G = 0;
      let B = 0;
      let A = 0;
      for (let sy = 0; sy < S; sy += 1) {
        for (let sx = 0; sx < S; sx += 1) {
          const u = ((px + (sx + 0.5) / S) / size) * 100; // 0..100 across the tile
          const v = ((py + (sy + 0.5) / S) / size) * 100;
          if (tile && radius > 0) {
            const qx = Math.min(Math.max(u, radius), 100 - radius);
            const qy = Math.min(Math.max(v, radius), 100 - radius);
            if (Math.hypot(u - qx, v - qy) > radius) continue;
          }
          // The mark's extent, `scale` of the tile wide, centred
          const k = (ew / 100) * (1 / scale);
          const h = paintMark(cx + (u - 50) * k, cy + (v - 50) * k, colors);
          const c = h ? hexRgb(h) : tile;
          if (!c) continue;
          R += c[0];
          G += c[1];
          B += c[2];
          A += 1;
        }
      }
      const i = (py * size + px) * 4;
      if (A > 0) {
        rgba[i] = Math.round(R / A);
        rgba[i + 1] = Math.round(G / A);
        rgba[i + 2] = Math.round(B / A);
      }
      rgba[i + 3] = Math.round((A / (S * S)) * 255);
    }
  }
  return encodePng(size, size, rgba);
};

/* ------------------------------------------------- the Windows icon (.ico) */

/** An .ico of PNG images (Windows Vista and later read PNG entries at every size). */
const encodeIco = (images) => {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, n) => {
    const e = 6 + 16 * n;
    header[e] = size >= 256 ? 0 : size;
    header[e + 1] = size >= 256 ? 0 : size;
    header.writeUInt16LE(1, e + 4); // planes
    header.writeUInt16LE(32, e + 6); // bits per pixel
    header.writeUInt32LE(png.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map((i) => i.png)]);
};

write(
  "brand/app.ico",
  encodeIco(
    [16, 24, 32, 48, 64, 128, 256].map((size) => ({
      size,
      // Small sizes: less corner and more mark, so it still reads at 16 px
      png: iconPng(size, size <= 32 ? { scale: 0.9, radius: 14 } : { scale: 0.78, radius: 20 }),
    })),
  ),
);
