import { create } from "zustand";
import { persist } from "zustand/middleware";

const MODES = ["auto", "light", "dark"];

const THEME_KEY = `${import.meta.env.VITE_STORE_KEY}-theme`;

// CR-063: the theme was saved as `-ui-theme` before; it's no longer read, so clear it
try {
  localStorage.removeItem(`${import.meta.env.VITE_STORE_KEY}-ui-theme`);
} catch {
  // Storage blocked: nothing saved to clear
}

/** The OS colour-scheme query (null outside the browser). */
const systemDark =
  typeof window !== "undefined"
    ? (window.matchMedia?.("(prefers-color-scheme: dark)") ?? null)
    : null;

/** The scheme a mode puts on screen — "auto" follows the OS. */
const resolve = (mode) =>
  mode === "auto" ? (systemDark?.matches ? "dark" : "light") : mode;

/** Reflect the resolved scheme onto <html> so CSS `.dark` overrides apply. */
const applyClass = (resolved) => {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", resolved === "dark");
};

export const useThemeStore = create(
  persist(
    (set) => ({
      // The user's choice: "light" (default, CR-063), "dark" or "auto" (follow the OS).
      mode: "light",
      // What is on screen right now — always "light" or "dark".
      resolved: "light",

      setMode: (mode) => {
        const resolved = resolve(mode);
        applyClass(resolved);
        set({ mode, resolved });
      },
    }),
    {
      // Read by the pre-paint script in index.html — keep the two in step.
      // CR-063: a new name (was `-ui-theme`), so every earlier choice is dropped and
      // everyone starts again on light.
      name: THEME_KEY,
      version: 1,
      // Only the choice is saved; `resolved` is worked out again on load.
      partialize: (state) => ({ mode: state.mode }),
      merge: (persisted, current) => {
        const mode = MODES.includes(persisted?.mode)
          ? persisted.mode
          : current.mode;
        return { ...current, mode, resolved: resolve(mode) };
      },
      // Re-sync the <html> class once the persisted value is rehydrated.
      onRehydrateStorage: () => (state) => {
        if (state) applyClass(state.resolved);
      },
    },
  ),
);

// While on "auto", follow the OS when it switches between light and dark.
systemDark?.addEventListener("change", () => {
  if (useThemeStore.getState().mode !== "auto") return;
  const resolved = resolve("auto");
  applyClass(resolved);
  useThemeStore.setState({ resolved });
});
