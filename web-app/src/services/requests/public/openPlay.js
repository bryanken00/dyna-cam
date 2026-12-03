import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";

import { getOpenPlaySessionApi, getOpenPlaySessionsApi } from "../../api/public/openPlay";
import {
  cancelHostedApi,
  getHostableBookingsApi,
  getHostedSessionApi,
  getMyHostedApi,
  hostSessionApi,
  confirmHostedRequestApi,
  declineHostedRequestApi,
  removeHostedPlayerApi,
  updateHostedApi,
  cancelPlaySpotApi,
  getMyPlayQueueApi,
  getMyPlaySpotsApi,
  joinOpenPlayApi,
  payPlaySpotApi,
} from "../../api/public/player";
import { usePlayerSignedIn } from "../../../store/playerStore";

// PLAN-009 phase C. Keys: ["openPlay", "list", from, days] · ["openPlay", "session", key] ·
// ["player", "playSpots", when]. Joining, paying or cancelling refreshes the session and my spots.

const retryUnless401 = (count, error) => error?.response?.status !== 401 && count < 2;

export const useGetOpenPlaySessions = ({ from, days = 7, kind, enabled = true }) =>
  useQuery({
    queryKey: ["openPlay", "list", from, days, kind || "all"],
    queryFn: () => getOpenPlaySessionsApi({ from, days, kind }),
    enabled,
    staleTime: 30 * 1000,
    placeholderData: (previous) => previous,
  });

/**
 * PLAN-009: Open Play four weeks at a time from `from` (the day strip and the
 * list load the next four weeks as the player scrolls), up to `maxDays` ahead.
 */
export const OPEN_PLAY_PAGE_DAYS = 28;
export const useGetOpenPlayPages = ({ from, kind, maxDays = 365 }) =>
  useInfiniteQuery({
    queryKey: ["openPlay", "pages", from, kind || "all"],
    initialPageParam: from,
    queryFn: ({ pageParam }) => getOpenPlaySessionsApi({ from: pageParam, days: OPEN_PLAY_PAGE_DAYS, kind }),
    getNextPageParam: (last, all) =>
      all.length * OPEN_PLAY_PAGE_DAYS >= maxDays ? undefined : dayjs(last.data.from).add(OPEN_PLAY_PAGE_DAYS, "day").format("YYYY-MM-DD"),
    staleTime: 30 * 1000,
  });

export const useGetOpenPlaySession = (playToken) =>
  useQuery({
    queryKey: ["openPlay", "session", playToken],
    queryFn: () => getOpenPlaySessionApi(playToken),
    enabled: !!playToken,
    staleTime: 15 * 1000,
    retry: (count, error) => error?.response?.status !== 404 && count < 2,
    // BUG-020: a page opened before the start turns Live by itself (and the player's
    // place in line appears); while Live, spots and the line keep moving
    refetchInterval: (query) => {
      const state = query.state.data?.data?.session?.state;
      if (state === "Live") return 30 * 1000;
      if (state === "Scheduled") return 60 * 1000;
      return false;
    },
    refetchOnWindowFocus: true,
  });

// CR-058: `enabled: false` waits (the Play tab loads past spots when their section is in view)
export const useGetMyPlaySpots = (when = "upcoming", { enabled = true } = {}) => {
  const signedIn = usePlayerSignedIn();
  return useQuery({
    queryKey: ["player", "playSpots", when],
    queryFn: () => getMyPlaySpotsApi(when),
    enabled: signedIn && enabled,
    staleTime: 15 * 1000,
    retry: retryUnless401,
  });
};

const useSpotMutation = (mutationFn) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["openPlay"] });
      queryClient.invalidateQueries({ queryKey: ["player", "playSpots"] });
    },
  });
};

// The page shows errors itself, so no toasts here
export const useJoinOpenPlay = () => useSpotMutation(joinOpenPlayApi);
export const usePayPlaySpot = () => useSpotMutation(payPlaySpotApi);
export const useCancelPlaySpot = () => useSpotMutation(cancelPlaySpotApi);

// PLAN-009 phase D: my place in line while the session runs — checked every 10 s
export const useGetMyPlayQueue = (signupCode, enabled) =>
  useQuery({
    queryKey: ["player", "playQueue", signupCode],
    queryFn: () => getMyPlayQueueApi(signupCode),
    enabled: !!signupCode && enabled,
    refetchInterval: 10 * 1000,
    retry: retryUnless401,
  });

// ── PLAN-009: hosting Open Play — ["player", "hostable"] · ["player", "hosted"] · ["player", "hosted", token]

// CR-058: `enabled: false` waits (the Play tab asks only when the player has a booking still to come)
export const useGetHostableBookings = ({ enabled = true } = {}) => {
  const signedIn = usePlayerSignedIn();
  return useQuery({
    queryKey: ["player", "hostable"],
    queryFn: getHostableBookingsApi,
    enabled: signedIn && enabled,
    staleTime: 30 * 1000,
    retry: retryUnless401,
  });
};

// CR-058: `enabled: false` waits (the Play tab asks only when the player has a booking still to come)
export const useGetMyHosted = ({ enabled = true } = {}) => {
  const signedIn = usePlayerSignedIn();
  return useQuery({
    queryKey: ["player", "hosted"],
    queryFn: getMyHostedApi,
    enabled: signedIn && enabled,
    staleTime: 15 * 1000,
    refetchInterval: 60 * 1000, // new requests to join
    retry: retryUnless401,
  });
};

export const useGetHostedSession = (playToken, enabled = true) =>
  useQuery({
    queryKey: ["player", "hosted", playToken],
    queryFn: () => getHostedSessionApi(playToken),
    enabled: !!playToken && enabled,
    staleTime: 10 * 1000,
    refetchInterval: 30 * 1000, // requests come in while the host has it open
    retry: (count, error) => ![401, 404].includes(error?.response?.status) && count < 2,
  });

const useHostMutation = (mutationFn) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["openPlay"] });
      queryClient.invalidateQueries({ queryKey: ["player", "hosted"] });
      queryClient.invalidateQueries({ queryKey: ["player", "hostable"] });
    },
  });
};

export const useHostSession = () => useHostMutation(hostSessionApi);
export const useUpdateHosted = () => useHostMutation(updateHostedApi);
export const useCancelHosted = () => useHostMutation(cancelHostedApi);
export const useRemoveHostedPlayer = () => useHostMutation(removeHostedPlayerApi);
export const useConfirmHostedRequest = () => useHostMutation(confirmHostedRequestApi);
export const useDeclineHostedRequest = () => useHostMutation(declineHostedRequestApi);
