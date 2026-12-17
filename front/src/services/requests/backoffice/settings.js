import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  getWatermarkApi,
  removeWatermarkLogoApi,
  updateWatermarkApi,
  uploadWatermarkLogoApi,
} from "../../api/backoffice/settings";

/** CR-065: DGSports-wide settings. Keys: ["backoffice", "settings", …]. */

// Query: the video watermark → data.watermark
export const useGetWatermark = () =>
  useQuery({
    queryKey: ["backoffice", "settings", "watermark"],
    queryFn: getWatermarkApi,
  });

const useWatermarkMutation = (mutationFn, { success, failure }) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (response) => {
      if (success) toast.success(success);
      queryClient.setQueryData(["backoffice", "settings", "watermark"], response);
      queryClient.invalidateQueries({ queryKey: ["backoffice", "activity"] });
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
    success: "Logo removed — the watermark is off",
    failure: "Failed to remove the logo",
  });
