import { RefreshCw, X } from "lucide-react";
import { useRegisterSW } from "virtual:pwa-register/react";

import { Button } from "@/components/ui/button";

// How often an open app asks for a new version (an installed app can stay open for days)
const CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * CR-058: registers the service worker (vite.config.js → VitePWA) and, when a new
 * version has downloaded, offers "New version — Reload" (a floating banner, so it
 * keeps a shadow like the other floating layers). Nothing reloads by itself:
 * a player in the middle of booking or paying finishes first. "Later" hides it until
 * the next new version (or the next time the app opens).
 *
 * Rendered only in production builds (App.jsx) — there's no service worker in dev.
 */
const PwaUpdatePrompt = () => {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW: (_swUrl, registration) => {
      if (!registration) return;
      setInterval(() => {
        // Not while offline — the check would only fail
        if (navigator.onLine !== false) registration.update().catch(() => {});
      }, CHECK_EVERY_MS);
    },
  });

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed z-50 inset-x-3 bottom-[calc(4rem+env(safe-area-inset-bottom)+0.75rem)] md:inset-x-auto md:right-6 md:bottom-6 md:w-96 p-3 pl-4 flex items-center gap-3 shadow-lg"
      style={{
        background: "var(--color-surface-raised)",
        border: "1px solid var(--color-line)",
        borderRadius: "var(--radius-card)",
      }}
    >
      <RefreshCw className="size-5 shrink-0" style={{ color: "var(--color-brand-blue)" }} />
      <span className="min-w-0 flex-1" style={{ fontSize: 14, color: "var(--color-text-dark)" }}>
        <span className="block" style={{ fontWeight: 600 }}>
          New version
        </span>
        <span className="block" style={{ fontSize: 12.5, color: "var(--color-text-secondary)" }}>
          Reload when you&apos;re done here to get it.
        </span>
      </span>
      <Button size="sm" onClick={() => updateServiceWorker(true)}>
        Reload
      </Button>
      <Button size="icon" variant="ghost" aria-label="Later" onClick={() => setNeedRefresh(false)}>
        <X />
      </Button>
    </div>
  );
};

export default PwaUpdatePrompt;
