import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { queryClient } from "../config/queryClient";

/**
 * PLAN-008 phase B: the back office's super-admin session — kept apart from the
 * staff `useAdminAuthStore` (its own tokens, from /api/v1/backoffice/auth; a staff
 * token never works there and this one never works in Admin). Same shape as the
 * admin store so the shared axios refresh / session-expired handling works for it
 * (`userTypeAuth.backoffice`). `userData` is the admin: { platformAdminId, firstName,
 * lastName, email, mustChangePassword, totpEnabled }.
 *
 * CR-056: no refresh token here — it lives in an HttpOnly cookie sent only to
 * /api/v1/backoffice/auth.
 */
export const useBackofficeAuthStore = create(
  persist(
    (set) => ({
      userData: null,
      token: null,
      setToken: (token) => set({ token }),
      setUserData: (userData) => set({ userData }),
      setSession: ({ token, userData }) => set({ token, userData }),
      reset: () => set({ userData: null, token: null }),
    }),
    {
      name: `${import.meta.env.VITE_STORE_KEY}-backoffice`,
      storage: createJSONStorage(() => localStorage),
      // A refresh token stored by an older version is dropped
      partialize: ({ userData, token }) => ({ userData, token }),
    },
  ),
);

// Signed out (or the session ended): forget the back office's cached data
useBackofficeAuthStore.subscribe((state, prevState) => {
  if (prevState.token && !state.token) {
    queryClient.removeQueries({ queryKey: ["backoffice"] });
  }
});

// CR-056: a session saved by an older version still holds its refresh token —
// write it again without it (the API no longer takes one from the page)
try {
  if (localStorage.getItem(useBackofficeAuthStore.persist.getOptions().name)?.includes('"refreshToken"')) {
    useBackofficeAuthStore.setState({});
  }
} catch {
  // storage blocked: nothing saved
}

// CR-056: another tab refreshed, signed in or signed out — take its session
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === useBackofficeAuthStore.persist.getOptions().name) {
      useBackofficeAuthStore.persist.rehydrate();
    }
  });
}
