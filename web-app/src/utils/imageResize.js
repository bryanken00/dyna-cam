/**
 * CR-058: shrink a picture in the browser before it's uploaded, so a 12 MB phone
 * camera photo becomes a ~1024 px file of a few hundred KB — under the API's size
 * limit and quick over mobile data.
 *
 * WebP where the browser can write it (it keeps a PNG's transparent background),
 * JPEG otherwise (Safari writes no WebP from a canvas). A picture already small
 * enough is sent as it is. One that can't be decoded here is returned unchanged,
 * so the caller's own type / size check still decides.
 */

export const PHOTO_MAX_SIDE = 1024;
const QUALITY = 0.85;
// A file this small and no bigger than PHOTO_MAX_SIDE is left alone
const SMALL_ENOUGH_BYTES = 1024 * 1024;

/** Decode the file into something a canvas can draw: an ImageBitmap, or an <img>. */
const decode = async (file) => {
  if (typeof createImageBitmap === "function") {
    try {
      // Honours the photo's EXIF rotation, so a portrait shot stays upright
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      // Falls through to the <img> route (older Safari)
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
};

const toBlob = (canvas, type) =>
  new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), type, QUALITY));

const renamed = (name, type) => {
  const base = (name || "photo").replace(/\.[^.]+$/, "") || "photo";
  return `${base}.${type === "image/webp" ? "webp" : "jpg"}`;
};

/**
 * @param {File} file — the picked picture
 * @param {number} [maxSide] — the longest side after resizing, in pixels
 * @returns {Promise<File>} the resized picture, or the original file
 */
export const resizeImageFile = async (file, maxSide = PHOTO_MAX_SIDE) => {
  if (!file || !String(file.type).startsWith("image/")) return file;

  let source;
  try {
    source = await decode(file);
  } catch {
    return file;
  }

  const width = source.width || source.naturalWidth;
  const height = source.height || source.naturalHeight;
  if (!width || !height) {
    source.close?.();
    return file;
  }
  if (Math.max(width, height) <= maxSide && file.size <= SMALL_ENOUGH_BYTES) {
    source.close?.();
    return file;
  }

  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    source.close?.();
    return file;
  }
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  source.close?.();

  let blob = await toBlob(canvas, "image/webp");
  if (!blob || blob.type !== "image/webp") {
    // JPEG has no transparency: paint a white backdrop first so a PNG's clear
    // background doesn't turn black
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    blob = await toBlob(canvas, "image/jpeg");
  }
  if (!blob) return file;
  // Never send a bigger file than the one picked
  if (blob.size >= file.size) return file;

  return new File([blob], renamed(file.name, blob.type), {
    type: blob.type,
    lastModified: Date.now(),
  });
};
