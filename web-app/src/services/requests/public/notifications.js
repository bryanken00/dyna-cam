import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getNotificationsApi, readNotificationsApi } from "../../api/public/player";
import { usePlayerSignedIn } from "../../../store/playerStore";

// ── PLAN-009: a player's in-app notifications — ["player", "notifications"] ──

const retryUnless401 = (count, error) => error?.response?.status !== 401 && count < 2;

/** The latest notices and the unread count; checked every minute while signed in. */
export const useGetNotifications = () => {
  const signedIn = usePlayerSignedIn();
  return useQuery({
    queryKey: ["player", "notifications"],
    queryFn: getNotificationsApi,
    enabled: signedIn,
    staleTime: 20 * 1000,
    refetchInterval: 60 * 1000,
    refetchOnWindowFocus: true,
    retry: retryUnless401,
  });
};

/** Mark these notices (ids) — or, with none, all of them — read. */
export const useReadNotifications = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids) => readNotificationsApi(ids),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["player", "notifications"] }),
  });
};
