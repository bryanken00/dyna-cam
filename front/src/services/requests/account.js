import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getMeApi,
  forgotPasswordApi,
  resetPasswordApi,
  updateProfileApi,
  changePasswordApi,
} from "../api/account";

export const useForgotPassword = () =>
  useMutation({ mutationFn: forgotPasswordApi });

export const useResetPassword = () =>
  useMutation({ mutationFn: resetPasswordApi });

// BUG-014: the signed-in staff member's saved profile (phone, image, role, company) —
// the login reply doesn't carry the phone, so Account Settings reads it from here
export const useGetMe = () =>
  useQuery({
    queryKey: ["account", "me"],
    queryFn: getMeApi,
    staleTime: 60 * 1000,
  });

export const useUpdateProfile = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateProfileApi,
    // BUG-014: the saved profile changed — don't let a cached copy bring the old one back
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["account", "me"] }),
  });
};

export const useChangePassword = () =>
  useMutation({ mutationFn: changePasswordApi });
