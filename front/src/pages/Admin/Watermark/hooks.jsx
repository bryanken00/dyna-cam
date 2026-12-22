import { useCallback, useEffect, useMemo } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import {
  useGetWatermark,
  useRemoveWatermarkLogo,
  useUpdateWatermark,
  useUploadWatermarkLogo,
} from "../../../services/requests/admin/watermark";
import { usePermissions } from "../../../hooks/usePermissions";
import { confirm } from "../../../store/confirmStore";

export const CORNERS = [
  { value: "BR", label: "Bottom right" },
  { value: "BL", label: "Bottom left" },
  { value: "TR", label: "Top right" },
  { value: "TL", label: "Top left" },
];
export const SIZES = [6, 8, 10, 12, 14, 16, 18, 20];
export const OPACITIES = [30, 40, 50, 60, 70, 85, 100];

const MAX_LOGO_BYTES = 1024 * 1024;

const corner = z.enum(["BR", "BL", "TR", "TL"]);
const widthPercent = z.number().int().min(6).max(20);
const opacity = z.number().int().min(30).max(100);

// Matches PUT /admin/watermark (CR-065 / CR-066: logo 2's fields end in 2)
const schema = z.object({
  enabled: z.boolean(),
  corner,
  widthPercent,
  opacity,
  corner2: corner,
  widthPercent2: widthPercent,
  opacity2: opacity,
});

const DEFAULTS = {
  enabled: false,
  corner: "BR",
  widthPercent: 12,
  opacity: 85,
  corner2: "BL",
  widthPercent2: 12,
  opacity2: 85,
};

/** The form's field names for logo 1 or 2. */
export const slotFields = (slot) => {
  const end = slot === 2 ? "2" : "";
  return { corner: `corner${end}`, widthPercent: `widthPercent${end}`, opacity: `opacity${end}` };
};

/**
 * What the recorder box does with the watermark (its last heartbeat, CR-065's
 * `system.watermark`): the dot's tone and the sentence shown beside its name.
 */
export const BOX_WATERMARK = {
  on: { tone: "success", text: "Adds the watermark to new game videos" },
  off: { tone: "muted", text: "Watermark off — videos go out without it" },
  "no-logo": {
    tone: "warning",
    text: "Couldn't use the logo yet — videos go out without it until it can",
  },
  "no-encoder": {
    tone: "warning",
    text: "No hardware video encoder on this machine — videos go out without the watermark. Set WATERMARK_SOFTWARE=true in the recorder's settings to use the processor (slow: a game takes about as long as it lasted).",
  },
  "old-software": {
    tone: "warning",
    text: "Older recorder software — update it to add the watermark",
  },
  unknown: { tone: "muted", text: "Not reported yet — it tells within a minute of starting" },
};

/**
 * CR-066 (standalone): Admin → Watermark — main's back office Settings (CR-065 /
 * PLAN-014) moved to the Admin portal. The logos burned into every game video and
 * save (the venue's recorder box adds them before sending to Google Drive). Up to two
 * logos (e.g. DiGiSports Cam on the right, the venue's on the left): upload each (a
 * PNG, sent as soon as it's picked), place it, size it, set its opacity, turn it on.
 * Turning on needs a logo; two logos never share a corner. Venues write to change it;
 * read to look.
 */
export const useWatermarkPage = () => {
  const { data, isLoading, error, refetch } = useGetWatermark();
  const watermark = data?.data?.watermark || null;
  const boxes = data?.data?.boxes || [];
  const { hasPermission } = usePermissions();
  const canWrite = hasPermission("venues", "list", "write");
  const updateMutation = useUpdateWatermark();
  const uploadMutation = useUploadWatermarkLogo();
  const removeMutation = useRemoveWatermarkLogo();

  const form = useForm({ resolver: zodResolver(schema), defaultValues: DEFAULTS });
  const values = useWatch({ control: form.control });

  const logos = useMemo(() => watermark?.logos || [], [watermark]);
  const hasLogo = logos.some((logo) => logo.logoUrl);
  const bothLogos = logos.length === 2 && logos.every((logo) => logo.logoUrl);

  useEffect(() => {
    if (!watermark) return;
    const values = { enabled: watermark.enabled };
    for (const logo of watermark.logos) {
      const names = slotFields(logo.slot);
      values[names.corner] = logo.corner;
      values[names.widthPercent] = logo.widthPercent;
      values[names.opacity] = logo.opacity;
    }
    form.reset({ ...DEFAULTS, ...values });
  }, [watermark, form]);

  const onSubmit = form.handleSubmit((formValues) => {
    // Two logos on top of each other: the API refuses it too (WATERMARK_SAME_CORNER)
    if (bothLogos && formValues.corner === formValues.corner2) {
      form.setError("corner2", { message: "Pick a different corner from logo 1" });
      return;
    }
    updateMutation.mutate(formValues);
  });

  const handlePickFile = useCallback(
    (slot, event) => {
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
      uploadMutation.mutate({ slot, file });
    },
    [uploadMutation],
  );

  const handleRemoveLogo = useCallback(
    async (slot) => {
      const otherHasLogo = logos.some((logo) => logo.slot !== slot && logo.logoUrl);
      const ok = await confirm({
        title: `Remove logo ${slot}`,
        description: otherHasLogo
          ? "New game videos keep the other logo. Videos already made keep theirs."
          : "It's the only logo, so the watermark turns off: new game videos go to Google Drive without it. Videos already made keep theirs.",
        confirmText: "Remove",
        cancelText: "Cancel",
        danger: true,
      });
      if (ok) removeMutation.mutate(slot);
    },
    [logos, removeMutation],
  );

  return {
    watermark,
    logos,
    hasLogo,
    boxes,
    canWrite,
    isLoading,
    error,
    refetch,
    form,
    preview: { ...DEFAULTS, ...values },
    onSubmit,
    saving: updateMutation.isPending,
    // Which slot is uploading / being removed, for its own spinner
    uploadingSlot: uploadMutation.isPending ? uploadMutation.variables?.slot : null,
    removingSlot: removeMutation.isPending ? removeMutation.variables : null,
    handlePickFile,
    handleRemoveLogo,
  };
};
