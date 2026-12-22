import { toast } from "sonner";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  getOnlinePaymentStatusApi,
  getPaymentOptionsApi,
  getPaymentsApi,
  refundPaymentApi,
} from "../../api/admin/payments";

// Query: Get payments (+ totals)
export const useGetPayments = (filters = {}) => {
  return useQuery({
    queryKey: ["payments", filters],
    queryFn: () => getPaymentsApi(filters),
    staleTime: 60 * 1000,
    placeholderData: keepPreviousData,
  });
};

// Query: CR-066 — is online payment on (run by DGSports)? → data.onlinePayment
export const useGetOnlinePaymentStatus = () => {
  return useQuery({
    queryKey: ["payments", "onlinePayment"],
    queryFn: getOnlinePaymentStatusApi,
    staleTime: 5 * 60 * 1000,
  });
};

// Query: venues for the Payments filter
export const useGetPaymentOptions = () => {
  return useQuery({
    queryKey: ["payments", "options"],
    queryFn: getPaymentOptionsApi,
    staleTime: 5 * 60 * 1000,
  });
};

// Mutation: Refund a payment — the clip locks again
export const useRefundPayment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: refundPaymentApi,
    onSuccess: (response) => {
      toast.success(
        response?.message || "Payment refunded — the clip is locked again",
      );
      queryClient.invalidateQueries({ queryKey: ["payments"] });
      queryClient.invalidateQueries({ queryKey: ["clips"] });
      queryClient.invalidateQueries({ queryKey: ["sessions"] }); // CR-015: a game locks again
      // BUG-024: a refunded booking shows Refunded, not "Refund failed"
      queryClient.invalidateQueries({ queryKey: ["bookings"] });
      // BUG-035: and an Open Play spot or tournament team shows Refunded
      queryClient.invalidateQueries({ queryKey: ["openPlay"] });
      queryClient.invalidateQueries({ queryKey: ["tournaments"] });
    },
    onError: (error) => {
      toast.error(
        error.response?.data?.message || "Failed to refund the payment",
      );
      queryClient.invalidateQueries({ queryKey: ["payments"] });
    },
  });
};
