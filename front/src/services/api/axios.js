import axios from "axios";
import { toast } from "sonner";
import { useAdminAuthStore } from "../../store/authStore";
import { useBackofficeAuthStore } from "../../store/backofficeStore";
import { useCsrfStore } from "../../store/csrfStore";

export const axiosInstance = axios.create({
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true,
});

export const userTypeAuth = {
  admin: "admin",
  // PLAN-008: the back office — its own tokens at /api/v1/backoffice/auth/*
  backoffice: "backoffice",
};

export const tokens = {
  [userTypeAuth.admin]: useAdminAuthStore,
  [userTypeAuth.backoffice]: useBackofficeAuthStore,
};

export const getUserToken = (userType = userTypeAuth.admin) => {
  return tokens[userType]?.getState();
};

// Methods that require CSRF protection
const CSRF_PROTECTED_METHODS = ["post", "patch", "put", "delete"];

// Methods that require Idempotency-Key header
const IDEMPOTENCY_PROTECTED_METHODS = ["post", "patch", "put", "delete"];

const shouldApplyCsrfToken = (config) => {
  const method = config.method?.toLowerCase();
  const isCsrfEndpoint = config.url?.includes("/csrf-token");
  return !isCsrfEndpoint && CSRF_PROTECTED_METHODS.includes(method);
};

const shouldApplyIdempotencyKey = (config) => {
  const method = config.method?.toLowerCase();
  const isCsrfEndpoint = config.url?.includes("/csrf-token");
  return !isCsrfEndpoint && IDEMPOTENCY_PROTECTED_METHODS.includes(method);
};

// Generate a unique idempotency key
export const generateIdempotencyKey = () => {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
};

// Add CSRF token interceptor to axiosInstance
axiosInstance.interceptors.request.use(
  (config) => {
    const csrfToken = useCsrfStore?.getState()?.csrfToken;

    if (shouldApplyCsrfToken(config)) {
      if (csrfToken) {
        config.headers["x-csrf-token"] = csrfToken;
      } else {
        console.warn("No CSRF token available!");
      }
    }

    // Add Idempotency-Key header for POST, PATCH, PUT, DELETE requests.
    // Never overwrite an existing key: interceptor retries (CSRF refetch)
    // re-enter here, and the retry must present the SAME key so the backend
    // treats it as the same logical request.
    if (shouldApplyIdempotencyKey(config) && !config.headers["Idempotency-Key"]) {
      config.headers["Idempotency-Key"] = generateIdempotencyKey();
    }

    return config;
  },
  (error) => Promise.reject(error),
);

// Add response interceptor for CSRF token refetch
axiosInstance.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Check for CSRF validation failure
    if (
      error.response?.status === 403 &&
      error.response?.data?.code === "CSRF_VALIDATION_FAILED" &&
      !originalRequest._retry
    ) {
      originalRequest._retry = true;

      try {
        // Fetch a new CSRF token. There is no /api/v1/auth/csrf-token route —
        // it 404s "API not found" and breaks the retry — so always use the
        // admin auth endpoint.
        const response = await axiosInstance.get(
          `/api/v1/${userTypeAuth.admin}/auth/csrf-token`,
        );
        const newCsrfToken = response.data.csrfToken;

        // Update the store with the new token
        useCsrfStore?.getState()?.setCsrfToken(newCsrfToken);

        // Update the original request with the new token if applicable
        if (shouldApplyCsrfToken(originalRequest)) {
          originalRequest.headers["x-csrf-token"] = newCsrfToken;
        }

        // Retry the original request
        return axiosInstance(originalRequest);
      } catch (refetchError) {
        console.error("Failed to refetch CSRF token:", refetchError);
        return Promise.reject(error);
      }
    }

    return Promise.reject(error);
  },
);

// ─── Token refresh (rotation-aware) ──────────────────────────────────
// CR-056: the refresh token is an HttpOnly cookie (sent only to
// /api/v1/<user>/auth); this page never sees it. The refresh body is empty and
// the CSRF header still goes with it.
//
// One in-flight refresh per user type; concurrent 401s await the same promise
// instead of each firing their own /refresh (which would invalidate each
// other under rotation). Across tabs (BUG-015), a Web Lock lets one tab refresh
// at a time, and a tab that waited first takes the access token another tab
// already stored instead of rotating the cookie again.
const refreshPromises = {
  [userTypeAuth.admin]: null,
  [userTypeAuth.backoffice]: null,
};

const acrossTabs = (user, task) =>
  typeof navigator !== "undefined" && navigator.locks?.request
    ? navigator.locks.request(`${import.meta.env.VITE_STORE_KEY}-${user}-refresh`, task)
    : task();

/** The access token another tab may have stored since this one last read it. */
const storedToken = (store) => {
  try {
    const raw = localStorage.getItem(store.persist.getOptions().name);
    return JSON.parse(raw)?.state?.token || null;
  } catch {
    return null;
  }
};

const performTokenRefresh = (user, staleToken) => {
  const store = tokens[user];
  if (!store?.getState()?.token) {
    return Promise.reject(new Error("Not signed in"));
  }

  return acrossTabs(user, async () => {
    const fromOtherTab = storedToken(store);
    if (fromOtherTab && fromOtherTab !== staleToken) {
      store.getState().setToken(fromOtherTab);
      return fromOtherTab;
    }

    // Use axiosInstance: it attaches the CSRF token and retries on CSRF failure
    const response = await axiosInstance.post(`/api/v1/${user}/auth/refresh`, {});

    const data = response.data?.data;
    const newAccessToken = data?.token || data?.accessToken?.token;
    if (!newAccessToken) {
      throw new Error("Refresh response did not include a token");
    }

    store.getState().setToken(newAccessToken);
    return newAccessToken;
  });
};

const getRefreshedToken = (user, staleToken) => {
  if (!refreshPromises[user]) {
    refreshPromises[user] = performTokenRefresh(user, staleToken).finally(() => {
      refreshPromises[user] = null;
    });
  }
  return refreshPromises[user];
};

// Reset the auth store — the <Auth> route guard reacts to the token clearing
// and redirects to the login page.
const handleSessionExpired = (user) => {
  const store = tokens[user];
  if (!store) return;
  const hadToken = !!store.getState().token;
  store.getState().reset();
  useCsrfStore?.getState()?.clearCsrfToken?.();
  if (hadToken) {
    toast.warning("Your session has expired. Please log in again.");
  }
};

// Cache for authenticated axios instances
const instanceCache = new Map();

export const createAxiosInstanceWithInterceptor = (
  type = "data",
  user = null,
) => {
  // Return cached instance if available - include user type in cache key
  const cacheKey = `${type}-${user || "default"}`;
  if (instanceCache.has(cacheKey)) {
    return instanceCache.get(cacheKey);
  }

  const headers = {};
  if (type === "data") {
    headers["Content-Type"] = "application/json";
  } else if (type === "multipart") {
    headers["Content-Type"] = "multipart/form-data";
  }

  const instance = axios.create({
    headers,
    withCredentials: true,
  });

  // Request interceptor: Add auth token and CSRF token
  instance.interceptors.request.use(
    (config) => {
      // Get fresh token state for each request
      const userTokenState = getUserToken(user);
      if (userTokenState?.token) {
        config.headers.Authorization = `Bearer ${userTokenState.token}`;
      } else {
        console.warn("No authentication token found");
      }

      // Add CSRF token for POST, PATCH, PUT, DELETE requests
      if (shouldApplyCsrfToken(config)) {
        const csrfToken = useCsrfStore?.getState()?.csrfToken;
        if (csrfToken) {
          config.headers["x-csrf-token"] = csrfToken;
        }
      }

      // Add Idempotency-Key header. Never overwrite an existing key —
      // interceptor retries (CSRF refetch, post-refresh 401 retry) re-enter
      // here and must present the SAME key so the backend treats them as the
      // same logical request.
      if (
        shouldApplyIdempotencyKey(config) &&
        !config.headers["Idempotency-Key"]
      ) {
        config.headers["Idempotency-Key"] = generateIdempotencyKey();
      }

      return config;
    },
    (error) => Promise.reject(error),
  );

  // Response interceptor: Handle CSRF failures and auth errors
  instance.interceptors.response.use(
    (response) => response,
    async (error) => {
      const errMessage = error.response?.data;
      const originalRequest = error.config;

      // Handle CSRF validation failure
      if (
        error.response?.status === 403 &&
        errMessage?.code === "CSRF_VALIDATION_FAILED" &&
        !originalRequest._retry
      ) {
        originalRequest._retry = true;

        try {
          // Fetch a new CSRF token using the user type's auth endpoint,
          // defaulting to admin — there is no /api/v1/auth route.
          const csrfEndpoint = `/api/v1/${user || userTypeAuth.admin}/auth/csrf-token`;
          const response = await axiosInstance.get(csrfEndpoint);
          const newCsrfToken = response.data.csrfToken;

          // Update the store with the new token
          useCsrfStore?.getState()?.setCsrfToken(newCsrfToken);

          // Update the original request with the new token if applicable
          if (shouldApplyCsrfToken(originalRequest)) {
            originalRequest.headers["x-csrf-token"] = newCsrfToken;
          }

          // Retry the original request
          return instance(originalRequest);
        } catch (refetchError) {
          console.error("Failed to refetch CSRF token:", refetchError);
          return Promise.reject(error);
        }
      }

      // A forced password change is pending for this account (it may have been
      // flagged after this session started). Mark it in the store so the <Auth>
      // guard sends the user to the password form.
      if (
        error.response?.status === 403 &&
        errMessage?.code === "PASSWORD_CHANGE_REQUIRED" &&
        user
      ) {
        const { userData, setUserData } = tokens[user].getState();
        if (userData && !userData.mustChangePassword) {
          setUserData({ ...userData, mustChangePassword: true });
        }
      }

      // Handle expired/invalid access tokens: try one refresh, then retry.
      // Concurrent 401s share the same in-flight refresh via getRefreshedToken.
      // INVALID_CREDENTIALS is not a session problem — it is a wrong password
      // typed into a form (e.g. "current password" on change-password), so it
      // must not trigger a refresh and a logout. CR-056: nor is TOTP_INVALID (a
      // wrong authenticator code typed into a form).
      if (
        error.response?.status === 401 &&
        !["INVALID_CREDENTIALS", "TOTP_INVALID"].includes(errMessage?.code) &&
        user
      ) {
        if (originalRequest._authRetry) {
          // The request already retried with a fresh token and still got 401
          handleSessionExpired(user);
          return Promise.reject(error);
        }
        originalRequest._authRetry = true;

        try {
          const sentToken = String(originalRequest.headers?.Authorization || "").replace(
            /^Bearer /,
            "",
          );
          const newToken = await getRefreshedToken(user, sentToken);
          originalRequest.headers.Authorization = `Bearer ${newToken}`;
          return instance(originalRequest);
        } catch {
          // Refresh failed (missing/expired/revoked refresh token)
          handleSessionExpired(user);
          return Promise.reject(error);
        }
      }

      return Promise.reject(error);
    },
  );

  // Cache the instance for reuse
  instanceCache.set(cacheKey, instance);

  return instance;
};

export default axiosInstance;
