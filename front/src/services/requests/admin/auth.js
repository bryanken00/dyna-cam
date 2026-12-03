import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAdminAuthStore } from "../../../store/authStore";
import { useCsrfStore } from "../../../store/csrfStore";
import {
  loginAdminApi,
  logoutAdminApi,
  getCsrfTokenApi,
} from "../../api/admin/auth";

export const useLoginAdminAuth = () => {
  const { setToken, setUserData, setPermissions } = useAdminAuthStore.getState();
  const { setCsrfToken } = useCsrfStore.getState();

  return useMutation({
    mutationFn: loginAdminApi,
    onSuccess: (response) => {
      // CR-056: the refresh token came back as an HttpOnly cookie, never in the body
      const { user, token, permissions } = response.data;
      setToken(token);
      setUserData(user);
      setPermissions(permissions || []);

      // Fetch CSRF token after successful login
      getCsrfTokenApi()
        .then((res) => {
          setCsrfToken(res.data?.csrfToken || res.csrfToken);
        })
        .catch((error) => {
          console.error("Failed to fetch CSRF token:", error);
        });

      toast.success("Login successful");
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || "Login failed");
    },
  });
};

export const useLogoutAdminAuth = () => {
  const { reset } = useAdminAuthStore.getState();
  const { clearCsrfToken } = useCsrfStore.getState();

  // BUG-052: the session lives in an HttpOnly cookie (CR-056) that only the server's
  // logout clears, so a call that didn't get through (offline, 5xx, a refused CSRF
  // re-fetch) keeps the person signed in and says so — signing out only here would
  // leave the session alive in this browser. The server answers 200 even for an
  // expired or missing session, so any reply it gives means it is gone.
  return useMutation({
    mutationFn: logoutAdminApi,
    onSuccess: () => {
      reset();
      clearCsrfToken();
      toast.success("Logged out successfully");
    },
    onError: () => {
      toast.error("Couldn't sign out — check your connection and try again");
    },
  });
};

export const useFetchCsrfToken = () => {
  const { setCsrfToken } = useCsrfStore.getState();

  return useMutation({
    mutationFn: getCsrfTokenApi,
    onSuccess: (data) => {
      setCsrfToken(data.csrfToken);
    },
    onError: (error) => {
      console.error("Failed to fetch CSRF token:", error);
    },
  });
};
