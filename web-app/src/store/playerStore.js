import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { queryClient } from "../config/queryClient";

/**
 * PLAN-006: the player signed in with Google on the player pages — kept apart
 * from the staff `useAdminAuthStore`. Only the refresh token is stored (30 days,
 * rotated on use); the 15-minute access token lives in memory and is fetched
 * again with it after a reload. The player's name and email are server data
 * (React Query, `["player", "me"]`), not kept here.
 */
/** Where the refresh token is kept (localStorage) — shared by every tab of this app. */
export const PLAYER_STORE_KEY = `${import.meta.env.VITE_STORE_KEY}-player`;

/**
 * BUG-015: the refresh token as another tab may have just written it. The token is
 * rotated on every refresh, so a tab must never refresh with a copy another tab has
 * already used — the API takes that as theft and ends every session of the player.
 */
export const readStoredRefreshToken = () => {
  try {
    return JSON.parse(localStorage.getItem(PLAYER_STORE_KEY) || "null")?.state?.refreshToken ?? null;
  } catch {
    return usePlayerStore.getState().refreshToken;
  }
};

/**
 * BUG-015 (round 2): only signing in, a refresh and signing out write the refresh token.
 * zustand `persist` saves on *every* change — so without this, `setAccessToken` in a tab
 * that missed another tab's update would write its stale token back over the current one.
 */
let tokenWriteAllowed = false;
const withTokenWrite = (fn) => {
  tokenWriteAllowed = true;
  try {
    fn();
  } finally {
    tokenWriteAllowed = false;
  }
};
const tokenStorage = {
  getItem: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key, value) => {
    if (!tokenWriteAllowed) return;
    try {
      localStorage.setItem(key, value);
    } catch {
      // storage blocked: the session lives in this tab only
    }
  },
  removeItem: (key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // storage blocked
    }
  },
};

export const usePlayerStore = create(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      setSession: ({ accessToken, refreshToken }) => withTokenWrite(() => set({ accessToken, refreshToken })),
      setAccessToken: (accessToken) => set({ accessToken }),
      clear: () => withTokenWrite(() => set({ accessToken: null, refreshToken: null })),
    }),
    {
      name: PLAYER_STORE_KEY,
      storage: createJSONStorage(() => tokenStorage),
      partialize: (state) => ({ refreshToken: state.refreshToken }),
    },
  ),
);

// Signed out (or the session ended): forget the player's cached data
usePlayerStore.subscribe((state, prevState) => {
  if (prevState.refreshToken && !state.refreshToken) {
    queryClient.removeQueries({ queryKey: ["player"] });
  }
});

// BUG-015 (round 2): a page restored from the back cache (back from Google or Xendit) got
// no storage events while it was away — take the stored token again
if (typeof window !== "undefined") {
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) usePlayerStore.persist.rehydrate();
  });
}

// BUG-015: another tab refreshed (or signed out) — take its token, so this tab never
// presents one that's already been rotated. Signed out there → signed out here.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== PLAYER_STORE_KEY) return;
    const next = readStoredRefreshToken();
    const { refreshToken, clear } = usePlayerStore.getState();
    if (next === refreshToken) return;
    if (!next) clear();
    else usePlayerStore.setState({ refreshToken: next });
  });
}

/** True while a player is signed in on this browser. */
export const usePlayerSignedIn = () => usePlayerStore((s) => !!s.refreshToken);
