import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { queryClient } from "../config/queryClient";

// Admin Auth Store
//
// CR-056: the refresh token is never here — the API keeps it in an HttpOnly cookie
// (sent only to /api/v1/admin/auth). This store holds the short-lived access token,
// the user and the permissions.
export const useAdminAuthStore = create(
  persist(
    (set) => ({
      userData: null,
      token: null,
      permissions: [],
      setToken: (token) => set({ token }),
      setUserData: (userData) => set({ userData }),
      setUser: (userData) => set({ userData }), // Alias for compatibility
      setPermissions: (permissions) => set({ permissions }),
      reset: () =>
        set({
          userData: null,
          token: null,
          permissions: [],
        }),
    }),
    {
      name: `${import.meta.env.VITE_STORE_KEY}-admin-auth`,
      storage: createJSONStorage(() => localStorage),
      // A refresh token stored by an older version is dropped
      partialize: ({ userData, token, permissions }) => ({ userData, token, permissions }),
    },
  ),
);

// Drop every cached query and mutation when the session ends — a manual logout
// or an expired/revoked token (axios `handleSessionExpired` → reset()) — so the
// next account to sign in on this tab never sees the previous one's data.
// Keyed on the token going from set → empty, so a token refresh (set → set) and
// a login (empty → set) leave the cache alone.
const clearQueryCacheOnLogout = (state, prevState) => {
  if (prevState.token && !state.token) queryClient.clear();
};

useAdminAuthStore.subscribe(clearQueryCacheOnLogout);

// CR-056: a session saved by an older version still holds its refresh token —
// write it again without it (the API no longer takes one from the page)
try {
  if (localStorage.getItem(useAdminAuthStore.persist.getOptions().name)?.includes('"refreshToken"')) {
    useAdminAuthStore.setState({});
  }
} catch {
  // storage blocked: nothing saved
}

// CR-056: another tab refreshed, signed in or signed out — take its session, so
// this tab never presents a refresh cookie that tab already rotated
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === useAdminAuthStore.persist.getOptions().name) {
      useAdminAuthStore.persist.rehydrate();
    }
  });
}
