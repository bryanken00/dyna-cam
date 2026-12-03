import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  acrossTabs,
  createPlayerBookingApi,
  followVenueApi,
  getPlayerFollowsApi,
  getPlayerSportsApi,
  getRecentVenuesApi,
  savePlayerSportApi,
  unfollowVenueApi,
  getOpenHoldApi,
  getPlayerGamesApi,
  getPlayerMeApi,
  logoutPlayerApi,
  refreshSettled,
  removePlayerPhotoApi,
  startPlayerSessionApi,
  updatePlayerProfileApi,
  uploadPlayerPhotoApi,
} from "../../api/public/player";
import { readStoredSignedIn, usePlayerSignedIn, usePlayerStore } from "../../../store/playerStore";

// A refused session (401) isn't worth retrying — the interceptor signed the player out
const retryUnless401 = (count, error) => error?.response?.status !== 401 && count < 2;

// Query: the signed-in player (name, email, photo, last phone)
export const useGetPlayerMe = () => {
  const signedIn = usePlayerSignedIn();
  return useQuery({
    queryKey: ["player", "me"],
    queryFn: getPlayerMeApi,
    enabled: signedIn,
    staleTime: 5 * 60 * 1000,
    retry: retryUnless401,
  });
};

// Query: the game log, one page of past bookings at a time
export const useGetPlayerGames = (page) => {
  const signedIn = usePlayerSignedIn();
  return useQuery({
    queryKey: ["player", "games", page],
    queryFn: () => getPlayerGamesApi({ page }),
    enabled: signedIn,
    staleTime: 30 * 1000,
    placeholderData: keepPreviousData,
    retry: retryUnless401,
  });
};

// Query: CR-057 — the player's booking still waiting for payment, for Book's banner
export const useGetOpenHold = () => {
  const signedIn = usePlayerSignedIn();
  return useQuery({
    queryKey: ["player", "openHold"],
    queryFn: getOpenHoldApi,
    enabled: signedIn,
    staleTime: 15 * 1000,
    refetchInterval: 60 * 1000,
    retry: retryUnless401,
  });
};

// Mutation: trade the sign-in code for a session
export const useStartPlayerSession = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: startPlayerSessionApi,
    onSuccess: (response) => {
      // CR-056: the refresh token came back as an HttpOnly cookie
      usePlayerStore.getState().setSession({ accessToken: response.data.accessToken.token });
      queryClient.invalidateQueries({ queryKey: ["player"] });
    },
  });
};

// Mutation: sign out here. BUG-052: only the API's logout clears the session cookie (CR-056),
// so if it can't be reached the player stays signed in (the caller says so) — a sign-out
// only in the page would leave the session alive in this browser.
export const useSignOutPlayer = () => {
  return useMutation({
    // BUG-015 (round 2): after any refresh in flight, under the same cross-tab lock — a
    // logout racing a refresh made the refresh reuse a revoked token, which ends every
    // session of the player (every tab and the mobile app)
    mutationFn: async () => {
      await refreshSettled();
      await acrossTabs(async () => {
        try {
          if (readStoredSignedIn()) await logoutPlayerApi();
        } catch (error) {
          // 401: the session had already ended — nothing left to sign out of
          if (error?.response?.status !== 401) throw error;
        }
        usePlayerStore.getState().clear();
      });
    },
  });
};

// Mutation: save the profile — the cached player is replaced with the saved one
export const useUpdatePlayerProfile = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updatePlayerProfileApi,
    onSuccess: (response) => {
      queryClient.setQueryData(["player", "me"], response);
    },
  });
};

// CR-052: Mutation: upload / change the player's own picture (a File)
export const useUploadPlayerPhoto = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: uploadPlayerPhotoApi,
    onSuccess: (response) => {
      queryClient.setQueryData(["player", "me"], response);
    },
  });
};

// CR-052: Mutation: remove the player's picture
export const useRemovePlayerPhoto = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: removePlayerPhotoApi,
    onSuccess: (response) => {
      queryClient.setQueryData(["player", "me"], response);
    },
  });
};

/**
 * Where a signed-in player must go first: their profile, until it's complete
 * (asked on the first sign-in). `null` when nothing's pending (or not known yet).
 * @param {string} next - where to come back to afterwards
 */
export const useProfileRedirect = (next) => {
  const { data } = useGetPlayerMe();
  const player = data?.data?.player;
  if (!player || player.profileComplete) return null;
  return `/me/profile?next=${encodeURIComponent(next)}`;
};

// Mutation: book as the signed-in player. The page shows errors itself, so no toast here.
export const useCreatePlayerBooking = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createPlayerBookingApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["player"] });
    },
  });
};

// ── PLAN-009 phase B ─────────────────────────────────────────────────────────

// Query: the player's sport profile (level, DUPR)
export const useGetPlayerSports = () => {
  const signedIn = usePlayerSignedIn();
  return useQuery({
    queryKey: ["player", "sports"],
    queryFn: getPlayerSportsApi,
    enabled: signedIn,
    staleTime: 5 * 60 * 1000,
    retry: retryUnless401,
  });
};

// Mutation: save one sport's answers — the cache takes the saved list
export const useSavePlayerSport = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: savePlayerSportApi,
    onSuccess: (response) => {
      queryClient.setQueryData(["player", "sports"], response);
    },
  });
};

// Query: the venues the player follows
// CR-058: `enabled: false` waits (the Play tab loads it when its section is in view)
export const useGetPlayerFollows = ({ enabled = true } = {}) => {
  const signedIn = usePlayerSignedIn();
  return useQuery({
    queryKey: ["player", "follows"],
    queryFn: getPlayerFollowsApi,
    enabled: signedIn && enabled,
    staleTime: 60 * 1000,
    retry: retryUnless401,
  });
};

// Mutation: follow (`on`) or unfollow a venue → the follow list and the venue list's counts refresh
export const useToggleFollow = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ venueKey, on }) => (on ? followVenueApi(venueKey) : unfollowVenueApi(venueKey)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["player", "follows"] });
      queryClient.invalidateQueries({ queryKey: ["publicVenues"] });
    },
  });
};

// Query: venues booked lately (Book again)
// CR-058: `enabled: false` waits (the Play tab loads it when its section is in view)
export const useGetRecentVenues = ({ enabled = true } = {}) => {
  const signedIn = usePlayerSignedIn();
  return useQuery({
    queryKey: ["player", "recent-venues"],
    queryFn: getRecentVenuesApi,
    enabled: signedIn && enabled,
    staleTime: 60 * 1000,
    retry: retryUnless401,
  });
};
