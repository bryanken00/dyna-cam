import { toast } from "sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  disconnectCompanyPaymentsApi,
  getCompanyPaymentsApi,
  retryBillerooPostsApi,
  saveCompanyPaymentsApi,
} from "../../api/admin/companyPayments";

// Query: is the company's online payment (Xendit or TLPE) connected → data.payment
export const useGetCompanyPayments = (options = {}) => {
  return useQuery({
    queryKey: ["companyPayments"],
    queryFn: getCompanyPaymentsApi,
    staleTime: 60 * 1000,
    ...options,
  });
};

// Mutation: connect / replace the company's Xendit or TLPE keys (the drawer shows the error itself)
export const useSaveCompanyPayments = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveCompanyPaymentsApi,
    onSuccess: (response) => {
      toast.success(response?.message || "Online payment connected");
      queryClient.invalidateQueries({ queryKey: ["companyPayments"] });
    },
  });
};

// Mutation: disconnect — the company's venues stop taking online payment
export const useDisconnectCompanyPayments = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: disconnectCompanyPaymentsApi,
    onSuccess: (response) => {
      toast.success(response?.message || "Online payment disconnected");
      queryClient.invalidateQueries({ queryKey: ["companyPayments"] });
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || "Failed to disconnect online payment");
    },
  });
};

// Mutation: PLAN-012 — post the company's failed Billeroo payments again
export const useRetryBillerooPosts = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: retryBillerooPostsApi,
    onSuccess: (response) => {
      toast.success(response?.message || "Posting to Billeroo again");
      queryClient.invalidateQueries({ queryKey: ["companyPayments"] });
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || "Failed to retry the Billeroo posts");
    },
  });
};
