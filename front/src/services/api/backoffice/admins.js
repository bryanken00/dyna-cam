import { createAxiosInstanceWithInterceptor, userTypeAuth } from "../axios";

/** PLAN-008 phase E: super admins — /api/v1/backoffice/admins. */
const backofficeApi = () => createAxiosInstanceWithInterceptor("data", userTypeAuth.backoffice);

// { status? } → { admins: [{ platformAdminId, firstName, lastName, email, status, mustChangePassword, totpEnabled, lastSignInAt, isSelf }] }
export const getAdminsApi = async (params) => {
  const response = await backofficeApi().get("/api/v1/backoffice/admins", { params });
  return response.data;
};

// { firstName, lastName, email } → { platformAdminId, email, temporaryPassword }
export const createAdminApi = async (payload) => {
  const response = await backofficeApi().post("/api/v1/backoffice/admins", payload);
  return response.data;
};

// { platformAdminId, data: { firstName, lastName } } → { admin }
export const updateAdminApi = async ({ platformAdminId, data }) => {
  const response = await backofficeApi().patch(`/api/v1/backoffice/admins/${platformAdminId}`, data);
  return response.data;
};

export const deactivateAdminApi = async (platformAdminId) => {
  const response = await backofficeApi().post(`/api/v1/backoffice/admins/${platformAdminId}/deactivate`);
  return response.data;
};

export const reactivateAdminApi = async (platformAdminId) => {
  const response = await backofficeApi().post(`/api/v1/backoffice/admins/${platformAdminId}/reactivate`);
  return response.data;
};

// → { email, temporaryPassword }
export const resetAdminPasswordApi = async (platformAdminId) => {
  const response = await backofficeApi().post(`/api/v1/backoffice/admins/${platformAdminId}/reset-password`);
  return response.data;
};

// CR-056: another super admin lost their phone and recovery codes — remove their
// authenticator (they set up a new one at their next sign-in). → { platformAdminId }
export const resetAdminAuthenticatorApi = async (platformAdminId) => {
  const response = await backofficeApi().post(`/api/v1/backoffice/admins/${platformAdminId}/reset-authenticator`);
  return response.data;
};
