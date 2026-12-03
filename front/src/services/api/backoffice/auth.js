import { axiosInstance, createAxiosInstanceWithInterceptor, userTypeAuth } from "../axios";

/**
 * PLAN-008 phase B: the back office's sign-in (DGSports super admins) —
 * /api/v1/backoffice/auth/*. Its own tokens (useBackofficeAuthStore).
 *
 * CR-056: two steps — the password, then a code from an authenticator app (set up
 * on the first sign-in). The refresh token is an HttpOnly cookie, never in a reply.
 */
const backofficeApi = () => createAxiosInstanceWithInterceptor("data", userTypeAuth.backoffice);

// { email, password } → { totpRequired, setupRequired, challenge, setup?: { secret, otpauthUri } }
export const loginBackofficeApi = async (payload) => {
  const response = await axiosInstance.post("/api/v1/backoffice/auth/login", payload);
  return response.data;
};

// { challenge, code } (6 digits, or a recovery code) → { token, admin, recoveryCodesLeft }
export const totpSignInBackofficeApi = async (payload) => {
  const response = await axiosInstance.post("/api/v1/backoffice/auth/totp", payload);
  return response.data;
};

// { challenge, code } (the first code from the new authenticator) → { token, admin, recoveryCodes }
export const totpSetupBackofficeApi = async (payload) => {
  const response = await axiosInstance.post("/api/v1/backoffice/auth/totp/setup", payload);
  return response.data;
};

// The refresh cookie is revoked and cleared by the API
export const logoutBackofficeApi = async () => {
  const response = await axiosInstance.post("/api/v1/backoffice/auth/logout", {});
  return response.data;
};

export const getBackofficeCsrfTokenApi = async () => {
  const response = await axiosInstance.get("/api/v1/backoffice/auth/csrf-token");
  return response.data;
};

// → { admin: { …, totpEnabled, totpEnabledAt, recoveryCodesLeft } }
export const getBackofficeMeApi = async () => {
  const response = await backofficeApi().get("/api/v1/backoffice/auth/me");
  return response.data;
};

// { currentPassword, newPassword } → a new session { token, admin }
export const changeBackofficePasswordApi = async (payload) => {
  const response = await backofficeApi().put("/api/v1/backoffice/auth/me/password", payload);
  return response.data;
};

// { code } (from the authenticator) → { recoveryCodes } — the old ones stop working
export const regenerateRecoveryCodesApi = async (payload) => {
  const response = await backofficeApi().post("/api/v1/backoffice/auth/me/recovery-codes", payload);
  return response.data;
};
