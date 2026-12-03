import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useBackofficeAuthStore } from "../../../store/backofficeStore";
import { useCsrfStore } from "../../../store/csrfStore";
import {
  changeBackofficePasswordApi,
  getBackofficeCsrfTokenApi,
  getBackofficeMeApi,
  loginBackofficeApi,
  logoutBackofficeApi,
  regenerateRecoveryCodesApi,
  totpSetupBackofficeApi,
  totpSignInBackofficeApi,
} from "../../api/backoffice/auth";

/**
 * Keep a signed-in session ({ token, admin } — CR-056: the refresh token came back
 * as an HttpOnly cookie). Setting the token sends the back office past its sign-in.
 */
export const startBackofficeSession = (data) => {
  useBackofficeAuthStore.getState().setSession({ token: data.token, userData: data.admin });
  getBackofficeCsrfTokenApi()
    .then((res) => useCsrfStore.getState().setCsrfToken(res.data?.csrfToken || res.csrfToken))
    .catch(() => {});
};

/** Step 1: the password → the authenticator step's challenge (the page shows errors). */
export const useLoginBackoffice = () => useMutation({ mutationFn: loginBackofficeApi });

/** Step 2: a code from the authenticator, or a recovery code → signed in. */
export const useBackofficeTotpSignIn = () =>
  useMutation({
    mutationFn: totpSignInBackofficeApi,
    onSuccess: (response) => {
      const { recoveryCodesLeft } = response.data;
      startBackofficeSession(response.data);
      if (typeof recoveryCodesLeft === "number" && recoveryCodesLeft <= 3) {
        toast.warning(
          `${recoveryCodesLeft} recovery code${recoveryCodesLeft === 1 ? "" : "s"} left — make new ones in Your account.`,
        );
      }
    },
  });

/**
 * Step 2 on a first sign-in: the first code from the new authenticator → the
 * session and 10 recovery codes. The page shows the codes, then calls
 * startBackofficeSession() itself.
 */
export const useBackofficeTotpSetup = () => useMutation({ mutationFn: totpSetupBackofficeApi });

export const useLogoutBackoffice = () =>
  useMutation({
    mutationFn: logoutBackofficeApi,
    // BUG-052: only the server's logout clears the session cookie (CR-056); it answers
    // 200 even for an expired session, so a failed call means it's still alive — stay
    // signed in and say so
    onSuccess: () => {
      useBackofficeAuthStore.getState().reset();
      useCsrfStore.getState().clearCsrfToken?.();
    },
    onError: () => {
      toast.error("Couldn't sign out — check your connection and try again");
    },
  });

// Query: the signed-in super admin → data.admin
export const useGetBackofficeMe = (options = {}) =>
  useQuery({
    queryKey: ["backoffice", "me"],
    queryFn: getBackofficeMeApi,
    staleTime: 5 * 60 * 1000,
    ...options,
  });

/** Change the password; the reply is a new session for this device. */
export const useChangeBackofficePassword = () =>
  useMutation({
    mutationFn: changeBackofficePasswordApi,
    onSuccess: (response) => {
      const { token, admin } = response.data;
      useBackofficeAuthStore.getState().setSession({ token, userData: admin });
      toast.success("Password changed");
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || "Failed to change the password");
    },
  });

/** New recovery codes (needs a code from the authenticator) → data.recoveryCodes, shown once. */
export const useRegenerateRecoveryCodes = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: regenerateRecoveryCodesApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["backoffice", "me"] });
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || "Failed to make new recovery codes");
    },
  });
};
