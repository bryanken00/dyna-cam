import { readFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// package.json is the single source of the app version (bumped by `/publish`).
const { version } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
);

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd());
  const isAnalyze = mode === "analyze";

  return {
    plugins: [
      react(),
      tailwindcss(),
      // CR-058: the service worker (Workbox, generated at build). It precaches the app
      // shell — the JS/CSS chunks, icons, the Latin fonts — so on weak signal only the
      // tiny index.html comes over the network; a page asked for with no connection at
      // all gets /offline.html (Try again). index.html itself isn't precached: every
      // page load gets the current one (no app opening offline into endless spinners).
      // Never /api/* or /public/uploads/*: those always go to the network. A new version waits until the player taps "Reload"
      // (components/PwaUpdatePrompt.jsx) — never a reload in the middle of a booking.
      // Off under `npm run dev`.
      VitePWA({
        registerType: "prompt",
        // Registered from the app's own bundle (virtual:pwa-register/react) — no inline
        // script, so the CSP stays script-src 'self'
        injectRegister: false,
        // public/site.webmanifest is the manifest (index.html links it)
        manifest: false,
        devOptions: { enabled: false },
        workbox: {
          globPatterns: [
            "offline.html",
            "theme.js",
            "site.webmanifest",
            "*.{png,svg}",
            "brand/*.svg",
            "assets/*.{js,css}",
            // Latin only — the other scripts' font files download if a page ever needs them
            "assets/*-latin-*.woff2",
          ],
          globIgnores: ["**/*.map", "stats.html"],
          // Hashed file names are their own version: no cache-busting query needed
          dontCacheBustURLsMatching: /^assets\//,
          cleanupOutdatedCaches: true,
          // The page request starts while the worker boots, so it adds no delay
          navigationPreload: true,
          // No SPA fallback: a page comes from the network; with no connection the
          // runtime route below shows offline.html
          navigateFallback: null,
          runtimeCaching: [
            {
              urlPattern: ({ request, url }) =>
                request.mode === "navigate" &&
                !url.pathname.startsWith("/api/") &&
                !url.pathname.startsWith("/public/uploads/"),
              handler: "NetworkOnly",
              options: { precacheFallback: { fallbackURL: "/offline.html" } },
            },
          ],
        },
      }),
      // `npm run build:analyze` → writes dist/stats.html and opens it
      isAnalyze &&
        visualizer({
          filename: "dist/stats.html",
          open: true,
          gzipSize: true,
          brotliSize: true,
        }),
    ].filter(Boolean),
    define: {
      // Read in app code as import.meta.env.APP_VERSION (e.g. the Sentry release tag).
      "import.meta.env.APP_VERSION": JSON.stringify(version),
      // Prefix for every browser-storage key (`${VITE_STORE_KEY}-admin-auth`, …) so
      // two apps built from this template on one origin never share a session.
      // Defined here so the fallback also reaches `%VITE_STORE_KEY%` in index.html.
      "import.meta.env.VITE_STORE_KEY": JSON.stringify(
        env.VITE_STORE_KEY || "app",
      ),
      // CR-058: this app's own address (https://…, no trailing slash) for index.html's
      // default link-preview picture. Empty → a path on the same host.
      "import.meta.env.VITE_PUBLIC_URL": JSON.stringify(
        (env.VITE_PUBLIC_URL || "").replace(/\/+$/, ""),
      ),
    },
    resolve: {
      alias: {
        // shadcn/ui components import via `@/…`; also usable in app code.
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    server: {
      host: true,
      port: 4022,
      strictPort: true,
      proxy: {
        "/api/v1": {
          target: env.VITE_API_URL,
          changeOrigin: true,
          secure: false,
        },
        "/public/uploads": {
          target: env.VITE_API_URL,
          changeOrigin: true,
          secure: false,
        },
      },
    },
    build: {
      // Enable code splitting
      rolldownOptions: {
        output: {
          codeSplitting: {
            // Vendor chunks for better caching
            groups: [
              {
                name: "react-vendor",
                test: /[\\/]node_modules[\\/](react|react-dom|react-router)[\\/]/,
              },
              {
                name: "query-vendor",
                test: /[\\/]node_modules[\\/]@tanstack[\\/]react-query[\\/]/,
              },
              {
                name: "utils-vendor",
                test: /[\\/]node_modules[\\/](axios|dayjs|zustand)[\\/]/,
              },
            ],
          },
        },
      },
      // Chunk size warnings
      chunkSizeWarningLimit: 1000,
      // "hidden" emits .map files WITHOUT the //# sourceMappingURL comment, so
      // production stack traces are resolvable after uploading the maps to
      // Sentry, but the maps are never advertised to (or fetched by) browsers.
      // push.sh deletes them before uploading (BUG-041) — never serve them.
      sourcemap: mode === "development" ? true : "hidden",
    },
    optimizeDeps: {
      // Pre-bundle dependencies for faster dev server
      include: [
        "react",
        "react-dom",
        "react-router",
        "@tanstack/react-query",
        "axios",
        "dayjs",
        "zustand",
        "clsx",
      ],
    },
  };
});
