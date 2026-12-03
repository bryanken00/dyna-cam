import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { queryClient } from "../config/queryClient";

/**
 * PLAN-006: the player signed in with Google on the player pages — kept apart
 * from the staff `useAdminAuthStore`. CR-056: the refresh token (30 days, rotated
 * on use) is an HttpOnly cookie the page never sees; only a `signedIn` flag is
 * stored, and the 15-minute access token lives in memory and is fetched again with
 * the cookie after a reload. The player's name and email are server data (React
 * Query, `["player", "me"]`), not kept here.
 */
export const usePlayerStore = create(
  persist(
    (set) => ({
      accessToken: null,
      signedIn: false,
      setSession: ({ accessToken }) => set({ accessToken, signedIn: true }),
      setAccessToken: (accessToken) => set({ accessToken }),
      clear: () => set({ accessToken: null, signedIn: false }),
    }),
    {
      name: `${import.meta.env.VITE_STORE_KEY}-player`,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ signedIn: state.signedIn }),
      // A refresh token stored by an older version: still signed in (the cookie
      // isn't there, so the first refresh signs the player out cleanly)
      merge: (persisted, current) => {
        const signedIn = Boolean(persisted?.signedIn || persisted?.refreshToken);
        return { ...current, signedIn, accessToken: signedIn ? current.accessToken : null };
      },
    },
  ),
);

// Signed out (or the session ended): forget the player's cached data
usePlayerStore.subscribe((state, prevState) => {
  if (prevState.signedIn && !state.signedIn) {
    queryClient.removeQueries({ queryKey: ["player"] });
  }
});

// CR-056: a session saved by an older version still holds its refresh token —
// write it again without it (the API no longer takes one from the page)
try {
  if (localStorage.getItem(usePlayerStore.persist.getOptions().name)?.includes('"refreshToken"')) {
    usePlayerStore.setState({});
  }
} catch {
  // storage blocked: nothing saved
}

// Signed in or out in another tab: follow it
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === usePlayerStore.persist.getOptions().name) {
      usePlayerStore.persist.rehydrate();
    }
  });
}

/** True while a player is signed in on this browser. */
export const usePlayerSignedIn = () => usePlayerStore((s) => s.signedIn);
