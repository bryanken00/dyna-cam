import { axiosInstance } from "../axios";

export const loginAdminApi = async (payload) => {
  const response = await axiosInstance.post(
    "/api/v1/admin/auth/login",
    payload,
  );
  return response.data;
};

// CR-056: the refresh token is the HttpOnly cookie the browser sends here — the
// backend revokes it and clears the cookie
export const logoutAdminApi = async () => {
  const response = await axiosInstance.post("/api/v1/admin/auth/logout", {});
  return response.data;
};

export const getCsrfTokenApi = async () => {
  const response = await axiosInstance.get("/api/v1/admin/auth/csrf-token");
  return response.data;
};
