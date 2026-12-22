import { toast } from "sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  disconnectPlatformPaymentsApi,
  getPlatformPaymentsApi,
  retryBillerooPostsApi,
  savePlatformPaymentsApi,
} from "../../api/backoffice/payments";

/** CR-066: DGSports' online-payment account. Keys: ["backoffice", "payments"]. */
const KEY = ["backoffice", "payments"];

// After a change: the account, and the Activity page that records it
const useRefresh = () => {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: KEY });
    queryClient.invalidateQueries({ queryKey: ["backoffice", "activity"] });
  };
};

// Query: is DGSports' online payment (Xendit or TLPE) connected → data.payment
export const useGetPlatformPayments = (options = {}) =>
  useQuery({
    queryKey: KEY,
    queryFn: getPlatformPaymentsApi,
    staleTime: 60 * 1000,
    ...options,
  });

// Mutation: connect / replace the Xendit or TLPE keys (the drawer shows the error itself)
export const useSavePlatformPayments = () => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: savePlatformPaymentsApi,
    onSuccess: (response) => {
      toast.success(response?.message || "Online payment connected");
      refresh();
    },
  });
};

// Mutation: disconnect — no venue takes online payment until it's connected again
export const useDisconnectPlatformPayments = () => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: disconnectPlatformPaymentsApi,
    onSuccess: (response) => {
      toast.success(response?.message || "Online payment disconnected");
      refresh();
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || "Failed to disconnect online payment");
    },
  });
};

// Mutation: PLAN-012 — post the failed Billeroo payments again
export const useRetryBillerooPosts = () => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: retryBillerooPostsApi,
    onSuccess: (response) => {
      toast.success(response?.message || "Posting to Billeroo again");
      refresh();
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || "Failed to retry the Billeroo posts");
    },
  });
};
