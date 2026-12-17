import { createAxiosInstanceWithInterceptor, userTypeAuth } from "../axios";

/** CR-065: DGSports-wide settings — /api/v1/backoffice/settings. */
const backofficeApi = () => createAxiosInstanceWithInterceptor("data", userTypeAuth.backoffice);
const backofficeMultipart = () =>
  createAxiosInstanceWithInterceptor("multipart", userTypeAuth.backoffice);

// → { watermark: { enabled, logoUrl (signed), corner, widthPercent, opacity } }
export const getWatermarkApi = async () => {
  const response = await backofficeApi().get("/api/v1/backoffice/settings/watermark");
  return response.data;
};

// { enabled?, corner?, widthPercent?, opacity? } → { watermark }
export const updateWatermarkApi = async (payload) => {
  const response = await backofficeApi().put("/api/v1/backoffice/settings/watermark", payload);
  return response.data;
};

// A PNG file → { watermark }
export const uploadWatermarkLogoApi = async (file) => {
  const formData = new FormData();
  formData.append("logo", file);
  const response = await backofficeMultipart().post(
    "/api/v1/backoffice/settings/watermark/logo",
    formData,
  );
  return response.data;
};

// → { watermark } (off, no logo)
export const removeWatermarkLogoApi = async () => {
  const response = await backofficeApi().delete("/api/v1/backoffice/settings/watermark/logo");
  return response.data;
};
