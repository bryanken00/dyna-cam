// Runs in <head> before the first paint (index.html). CR-056: a file rather than an
// inline script, so the Content-Security-Policy can be script-src 'self'.
(function () {
  var root = document.documentElement;

  // The saved theme (or the OS one on "auto"), so the page never flashes the wrong
  // mode. Mirrors src/store/themeStore.js.
  try {
    var meta = document.querySelector('meta[name="dgs-store-key"]');
    var storeKey = meta ? meta.getAttribute("content") : "";
    var saved = JSON.parse(localStorage.getItem(storeKey + "-ui-theme") || "null");
    // v0 saves predate "auto"; the store resets them to auto, so match that.
    var mode = saved && saved.version >= 1 ? saved.state.mode : "auto";
    var dark =
      mode === "dark" ||
      (mode !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) root.classList.add("dark");
  } catch {
    // Storage blocked: the app applies the theme once it starts
  }

  // CR-036: the opening splash shows once per tab (src/components/splash/startSplash.js)
  try {
    if (sessionStorage.getItem("dg-splash-seen") === "1") root.classList.add("dg-splash-seen");
  } catch {
    // Storage blocked: the splash shows again
  }
})();
