import { createAxiosInstanceWithInterceptor, userTypeAuth } from "../axios";

/** CR-066 (standalone): the video watermark — /api/v1/admin/watermark. */
const api = createAxiosInstanceWithInterceptor("data", userTypeAuth.admin);
const multipart = createAxiosInstanceWithInterceptor("multipart", userTypeAuth.admin);

// → { watermark: { enabled, logoUrl (signed), corner, widthPercent, opacity },
//     boxes: [{ name, online, watermark }] }
export const getWatermarkApi = async () => {
  const response = await api.get("/api/v1/admin/watermark");
  return response.data;
};

// { enabled?, corner?, widthPercent?, opacity? } → { watermark, boxes }
export const updateWatermarkApi = async (payload) => {
  const response = await api.put("/api/v1/admin/watermark", payload);
  return response.data;
};

// A PNG file → { watermark, boxes }
export const uploadWatermarkLogoApi = async (file) => {
  const formData = new FormData();
  formData.append("logo", file);
  const response = await multipart.post("/api/v1/admin/watermark/logo", formData);
  return response.data;
};

// → { watermark, boxes } (off, no logo)
export const removeWatermarkLogoApi = async () => {
  const response = await api.delete("/api/v1/admin/watermark/logo");
  return response.data;
};
