import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { queryClient } from "../config/queryClient";

/**
 * PLAN-006: the player signed in with Google on the player pages — kept apart
 * from the staff `useAdminAuthStore`. CR-056: the refresh token (30 days, rotated
 * on use) is an HttpOnly cookie this page never sees; only a `signedIn` flag is
 * stored. The 15-minute access token lives in memory and is fetched again with the
 * cookie after a reload. The player's name and email are server data (React Query,
 * `["player", "me"]`), not kept here.
 */
/** Where the signed-in flag is kept (localStorage) — shared by every tab of this app. */
export const PLAYER_STORE_KEY = `${import.meta.env.VITE_STORE_KEY}-player`;

/**
 * BUG-015: is the player signed in, as another tab may have just written it? A tab
 * that missed a sign-out elsewhere must not refresh (and so sign back in).
 */
export const readStoredSignedIn = () => {
  try {
    const state = JSON.parse(localStorage.getItem(PLAYER_STORE_KEY) || "null")?.state;
    return Boolean(state?.signedIn || state?.refreshToken);
  } catch {
    return usePlayerStore.getState().signedIn;
  }
};

/**
 * BUG-015 (round 2): only signing in, a refresh and signing out write the stored flag.
 * zustand `persist` saves on *every* change — so without this, `setAccessToken` in a tab
 * that missed another tab's update would write its stale flag back over the current one.
 */
let storeWriteAllowed = false;
const withStoreWrite = (fn) => {
  storeWriteAllowed = true;
  try {
    fn();
  } finally {
    storeWriteAllowed = false;
  }
};
const flagStorage = {
  getItem: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key, value) => {
    if (!storeWriteAllowed) return;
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
      signedIn: false,
      setSession: ({ accessToken }) => withStoreWrite(() => set({ accessToken, signedIn: true })),
      setAccessToken: (accessToken) => set({ accessToken }),
      clear: () => withStoreWrite(() => set({ accessToken: null, signedIn: false })),
    }),
    {
      name: PLAYER_STORE_KEY,
      storage: createJSONStorage(() => flagStorage),
      partialize: (state) => ({ signedIn: state.signedIn }),
      // A refresh token saved by an older version counts as signed in (the cookie
      // isn't there, so the first refresh signs the player out cleanly)
      merge: (persisted, current) => {
        const signedIn = Boolean(persisted?.signedIn || persisted?.refreshToken);
        return { ...current, signedIn, accessToken: signedIn ? current.accessToken : null };
      },
    },
  ),
);

// CR-056: a refresh token saved by an older version — write the flag again without it
try {
  if (localStorage.getItem(PLAYER_STORE_KEY)?.includes('"refreshToken"')) {
    withStoreWrite(() => usePlayerStore.setState({}));
  }
} catch {
  // storage blocked: nothing saved
}

// Signed out (or the session ended): forget the player's cached data
usePlayerStore.subscribe((state, prevState) => {
  if (prevState.signedIn && !state.signedIn) {
    queryClient.removeQueries({ queryKey: ["player"] });
  }
});

// BUG-015 (round 2): a page restored from the back cache (back from Google or Xendit) got
// no storage events while it was away — read the stored flag again
if (typeof window !== "undefined") {
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) usePlayerStore.persist.rehydrate();
  });
}

// BUG-015: another tab signed in or out — follow it. Signed out there → signed out here.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== PLAYER_STORE_KEY) return;
    const next = readStoredSignedIn();
    const { signedIn, clear } = usePlayerStore.getState();
    if (next === signedIn) return;
    if (!next) clear();
    else usePlayerStore.setState({ signedIn: true });
  });
}

/** True while a player is signed in on this browser. */
export const usePlayerSignedIn = () => usePlayerStore((s) => s.signedIn);
