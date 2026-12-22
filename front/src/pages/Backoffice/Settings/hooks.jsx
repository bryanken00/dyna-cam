import { useCallback, useEffect, useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import {
  useGetWatermark,
  useRemoveWatermarkLogo,
  useUpdateWatermark,
  useUploadWatermarkLogo,
} from "../../../services/requests/backoffice/settings";
import {
  useDisconnectPlatformPayments,
  useGetPlatformPayments,
  useRetryBillerooPosts,
} from "../../../services/requests/backoffice/payments";
import { confirm } from "../../../store/confirmStore";
import { copyText } from "../../../utils/clipboard";

export const CORNERS = [
  { value: "BR", label: "Bottom right" },
  { value: "BL", label: "Bottom left" },
  { value: "TR", label: "Top right" },
  { value: "TL", label: "Top left" },
];
export const SIZES = [6, 8, 10, 12, 14, 16, 18, 20];
export const OPACITIES = [30, 40, 50, 60, 70, 85, 100];

const MAX_LOGO_BYTES = 1024 * 1024;

// Matches PUT /backoffice/settings/watermark (CR-065)
const schema = z.object({
  enabled: z.boolean(),
  corner: z.enum(["BR", "BL", "TR", "TL"]),
  widthPercent: z.number().int().min(6).max(20),
  opacity: z.number().int().min(30).max(100),
});

const DEFAULTS = { enabled: false, corner: "BR", widthPercent: 12, opacity: 85 };

/**
 * CR-065 / PLAN-014: the back office's Settings — DGSports' watermark on every game
 * video and save (the venue's recorder box burns it in before sending to Google
 * Drive). Upload the logo (a PNG, sent as soon as it's picked), place it, size it,
 * set its opacity, turn it on. Turning on needs a logo.
 */
export const useBackofficeSettings = () => {
  const { data, isLoading, error, refetch } = useGetWatermark();
  const watermark = data?.data?.watermark || null;
  const updateMutation = useUpdateWatermark();
  const uploadMutation = useUploadWatermarkLogo();
  const removeMutation = useRemoveWatermarkLogo();
  const fileInputId = useId();

  const form = useForm({ resolver: zodResolver(schema), defaultValues: DEFAULTS });
  const values = useWatch({ control: form.control });

  useEffect(() => {
    if (!watermark) return;
    form.reset({
      enabled: watermark.enabled,
      corner: watermark.corner,
      widthPercent: watermark.widthPercent,
      opacity: watermark.opacity,
    });
  }, [watermark, form]);

  const onSubmit = form.handleSubmit((formValues) => updateMutation.mutate(formValues));

  const handlePickFile = useCallback(
    (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      if (file.type !== "image/png") {
        toast.error("Use a PNG logo (with a transparent background)");
        return;
      }
      if (file.size > MAX_LOGO_BYTES) {
        toast.error("The logo can be at most 1 MB");
        return;
      }
      uploadMutation.mutate(file);
    },
    [uploadMutation],
  );

  const handleRemoveLogo = useCallback(async () => {
    const ok = await confirm({
      title: "Remove the logo",
      description:
        "The watermark turns off: new game videos go to Google Drive without it. Videos already made keep theirs.",
      confirmText: "Remove",
      cancelText: "Cancel",
      danger: true,
    });
    if (ok) removeMutation.mutate();
  }, [removeMutation]);

  return {
    watermark,
    isLoading,
    error,
    refetch,
    form,
    preview: { ...DEFAULTS, ...values },
    onSubmit,
    saving: updateMutation.isPending,
    uploading: uploadMutation.isPending,
    removing: removeMutation.isPending,
    fileInputId,
    handlePickFile,
    handleRemoveLogo,
  };
};

/**
 * CR-066: DGSports' own online-payment account (Xendit or TLPE, with Billeroo), which
 * every company's players pay into — moved here from Admin → Payments. Super admins
 * connect it, change its keys, disconnect it, and post failed Billeroo payments again.
 */
export const useOnlinePaymentSettings = () => {
  const { data, isLoading, error, refetch } = useGetPlatformPayments();
  const payment = data?.data?.payment || null;
  const disconnectMutation = useDisconnectPlatformPayments();
  const retryBillerooMutation = useRetryBillerooPosts();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const providerName = payment?.provider === "tlpe" ? "TLPE" : "Xendit";

  const handleConnect = useCallback(() => setDrawerOpen(true), []);
  const handleDrawerClose = useCallback(() => setDrawerOpen(false), []);
  const handleCopyUrl = useCallback(async (url, copiedMessage) => {
    if (!url) return;
    const ok = await copyText(url);
    if (ok) toast.success(copiedMessage);
    else toast.error("Couldn't copy the URL");
  }, []);
  const handleRetryBilleroo = useCallback(() => retryBillerooMutation.mutate(), [retryBillerooMutation]);
  const handleDisconnect = useCallback(async () => {
    const ok = await confirm({
      title: `Disconnect ${providerName}`,
      description: `No venue of any company can take online bookings or pay links until online payment is connected again. Payments already made stay, and refunds of them need ${providerName} connected.`,
      confirmText: "Disconnect",
      cancelText: "Cancel",
      danger: true,
    });
    if (ok) disconnectMutation.mutate();
  }, [disconnectMutation, providerName]);

  return {
    payment,
    isLoading,
    error,
    refetch,
    drawerOpen,
    handleConnect,
    handleDrawerClose,
    handleCopyUrl,
    handleRetryBilleroo,
    handleDisconnect,
    isDisconnecting: disconnectMutation.isPending,
    isRetryingBilleroo: retryBillerooMutation.isPending,
  };
};
