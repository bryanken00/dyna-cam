import { createAxiosInstanceWithInterceptor, userTypeAuth } from "../axios";

/** CR-066 (standalone): the video watermark — /api/v1/admin/watermark. */
const api = createAxiosInstanceWithInterceptor("data", userTypeAuth.admin);
const multipart = createAxiosInstanceWithInterceptor("multipart", userTypeAuth.admin);

// → { watermark: { enabled, logos: [{ slot, logoUrl (signed), corner, widthPercent, opacity }] },
//     boxes: [{ name, online, watermark }] } — two logo slots (CR-066), e.g. left and right
export const getWatermarkApi = async () => {
  const response = await api.get("/api/v1/admin/watermark");
  return response.data;
};

// { enabled?, corner?, widthPercent?, opacity?, corner2?, widthPercent2?, opacity2? }
// → { watermark, boxes }; the two logos can't share a corner (409 WATERMARK_SAME_CORNER)
export const updateWatermarkApi = async (payload) => {
  const response = await api.put("/api/v1/admin/watermark", payload);
  return response.data;
};

// { slot: 1 | 2, file: a PNG } → { watermark, boxes }
export const uploadWatermarkLogoApi = async ({ slot, file }) => {
  const formData = new FormData();
  formData.append("logo", file);
  const response = await multipart.post(`/api/v1/admin/watermark/logo/${slot}`, formData);
  return response.data;
};

// slot 1 | 2 → { watermark, boxes } (with no logo left, the watermark is off)
export const removeWatermarkLogoApi = async (slot) => {
  const response = await api.delete(`/api/v1/admin/watermark/logo/${slot}`);
  return response.data;
};
