import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  getWatermarkApi,
  removeWatermarkLogoApi,
  updateWatermarkApi,
  uploadWatermarkLogoApi,
} from "../../api/admin/watermark";

/** CR-066 (standalone): the video watermark. Key: ["watermark"]. */
const KEY = ["watermark"];

// Query: the watermark and the recorder boxes → data.watermark, data.boxes
export const useGetWatermark = () =>
  useQuery({
    queryKey: KEY,
    queryFn: getWatermarkApi,
  });

const useWatermarkMutation = (mutationFn, { success, failure }) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (response) => {
      // The API's own message says what happened (e.g. "Logo removed — the watermark is off")
      if (success) toast.success(response?.message || success);
      queryClient.setQueryData(KEY, response);
      queryClient.invalidateQueries({ queryKey: ["audit-trail"] });
    },
    onError: (error) => toast.error(error.response?.data?.message || failure),
  });
};

export const useUpdateWatermark = () =>
  useWatermarkMutation(updateWatermarkApi, {
    success: "Watermark saved",
    failure: "Failed to save the watermark",
  });

export const useUploadWatermarkLogo = () =>
  useWatermarkMutation(uploadWatermarkLogoApi, {
    success: "Logo uploaded",
    failure: "Failed to upload the logo",
  });

export const useRemoveWatermarkLogo = () =>
  useWatermarkMutation(removeWatermarkLogoApi, {
    success: "Logo removed",
    failure: "Failed to remove the logo",
  });
