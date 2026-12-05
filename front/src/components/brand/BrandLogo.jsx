import { APP_NAME } from "./appName";

/*
 * CR-063: the DiGiSports Cam logo — the supplied artwork, cut out of its white by
 * `node scripts/brand-icons.mjs` (from scripts/brand/digisports-cam-supplied.png).
 * Navy and red on a light page; white and red in the dark theme and on the navy
 * brand band. Never hand-edit the PNGs: run the script.
 */
const ON_LIGHT = "/brand/logo.png";
const ON_DARK = "/brand/logo-on-dark.png";
const RATIO = 2.7907; // the trimmed artwork's width / height (the script prints it)

/**
 * Props: `height` (px, default 32); `onDark` (default false) — always the white
 * version (on the navy band); otherwise it follows the theme; `title` — the
 * accessible name (default the app's name; pass "" where text next to it says it).
 */
const BrandLogo = ({ height = 32, onDark = false, title = APP_NAME }) => {
  const img = (src, className) => (
    <img
      src={src}
      width={Math.round(height * RATIO)}
      height={height}
      alt={title}
      aria-hidden={title ? undefined : true}
      className={`block shrink-0 select-none ${className}`}
      draggable={false}
    />
  );
  if (onDark) return img(ON_DARK, "");
  return (
    <>
      {img(ON_LIGHT, "dark:hidden")}
      {img(ON_DARK, "hidden dark:block")}
    </>
  );
};

export default BrandLogo;
