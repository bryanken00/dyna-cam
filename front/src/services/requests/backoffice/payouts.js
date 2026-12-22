import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  getPayoutApi,
  getPayoutsApi,
  makePayoutsApi,
  recalculatePayoutApi,
  recordPayoutApi,
  removePayoutApi,
} from "../../api/backoffice/payouts";

/** PLAN-015 phase B: payouts to companies. Keys: ["backoffice", "payouts", …]. */

// Query: a page of statements → data.statements, data.totals, data.latestMonth, data.pagination
export const useGetPayouts = (params, { enabled = true } = {}) =>
  useQuery({
    queryKey: ["backoffice", "payouts", "list", params],
    queryFn: () => getPayoutsApi(params),
    placeholderData: keepPreviousData,
    enabled,
  });

// Query: one statement → data.statement
export const useGetPayout = (payoutStatementId) =>
  useQuery({
    queryKey: ["backoffice", "payouts", "detail", payoutStatementId],
    queryFn: () => getPayoutApi(payoutStatementId),
    enabled: !!payoutStatementId,
  });

const usePayoutMutation = (mutationFn, { success, failure }) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (response) => {
      if (success) toast.success(typeof success === "function" ? success(response) : success);
      queryClient.invalidateQueries({ queryKey: ["backoffice", "payouts"] });
      queryClient.invalidateQueries({ queryKey: ["backoffice", "activity"] });
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || failure);
    },
  });
};

// Mutation: last month's (or { month }'s) statements now → data.made
export const useMakePayouts = () =>
  usePayoutMutation(makePayoutsApi, {
    success: (response) => response?.message || "Statements made",
    failure: "Failed to make the statements",
  });

// Mutation: Paid — record a transfer (may be less than the balance) → data.statement
export const useRecordPayout = () =>
  usePayoutMutation(recordPayoutApi, {
    success: (response) => response?.message || "Payout recorded",
    failure: "Failed to record the payout",
  });

// Mutation: remove a payout recorded by mistake (with a reason)
export const useRemovePayout = () =>
  usePayoutMutation(removePayoutApi, { success: "Payout removed", failure: "Failed to remove the payout" });

// Mutation: redo a statement's lines and amounts (nothing paid on it)
export const useRecalculatePayout = () =>
  usePayoutMutation(recalculatePayoutApi, {
    success: "Statement recalculated",
    failure: "Failed to recalculate the statement",
  });
