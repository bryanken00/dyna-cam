import { createAxiosInstanceWithInterceptor, userTypeAuth } from "../axios";

const api = createAxiosInstanceWithInterceptor("data", userTypeAuth.admin);

/** CR-059: one city's barangays → { barangays: [{ code, name }] }. */
export const getBarangaysApi = async (cityMunCode) => {
  const response = await api.get("/api/v1/admin/address/barangays", { params: { city: cityMunCode } });
  return response.data;
};
