import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useNavigate, useSearchParams } from "react-router";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { apiErrorMessage } from "../../../utils/apiError";
import { getImageUrl, validateImageFile } from "../../../utils/upload";
import { resizeImageFile } from "../../../utils/imageResize";
import { zPhone } from "../../../utils/phoneFormat";
import { usePlayerSignedIn } from "../../../store/playerStore";
import {
  useGetPlayerMe,
  useGetPlayerSports,
  useRemovePlayerPhoto,
  useSavePlayerSport,
  useUpdatePlayerProfile,
  useUploadPlayerPhoto,
} from "../../../services/requests/public/player";
import { NOT_SAID, SKILL_LEVELS } from "../../../utils/venueFacts";
// BUG-033: the same allow-list as the sign-in page — a crafted `next` crashed the page
import { safeNext } from "../../../utils/safeNext";
import { usePageTitle } from "../../../hooks/usePageTitle";

// Mirrors playerProfileSchema: first and last name; the middle name and phone optional
const namePart = (label) =>
  z.string().trim().min(1, `Enter your ${label}`).max(50, `Keep your ${label} under 50 characters`);
const profileSchema = z.object({
  firstName: namePart("first name"),
  middleName: z.string().trim().max(50, "Keep your middle name under 50 characters"),
  lastName: namePart("last name"),
  phone: zPhone,
});

// CR-052: what PUT /player/me/photo takes
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_MAX_MB = 5;
const photoErrorMessage = (err, fallback) =>
  apiErrorMessage(err) || (err?.response ? fallback : "Couldn't reach DGSports — check your connection.");

/**
 * `/me/profile` (PLAN-006): the player's name and phone. Asked once, right
 * after the first Google sign-in (filled in from Google where it can), and
 * editable later from the account menu. Booking needs it.
 */
export const useProfilePageHooks = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get("next"));

  const signedIn = usePlayerSignedIn();
  const { data, isLoading, error, refetch, isFetching } = useGetPlayerMe();
  const player = data?.data?.player || null;
  usePageTitle("Profile");
  const firstTime = !!player && !player.profileComplete;
  const cameFromPage = params.has("next");
  const saveMutation = useUpdatePlayerProfile();
  const [saveError, setSaveError] = useState("");

  const form = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: { firstName: "", middleName: "", lastName: "", phone: "" },
    mode: "onTouched",
  });

  // Fill the form once the player is loaded (Google's names on a first sign-in)
  const filled = useRef(false);
  useEffect(() => {
    if (!player || filled.current) return;
    filled.current = true;
    form.reset({
      firstName: player.firstName || "",
      middleName: player.middleName || "",
      lastName: player.lastName || "",
      phone: player.phone || "",
    });
  }, [player, form]);

  const handleSave = useCallback(
    (values) => {
      setSaveError("");
      saveMutation.mutate(
        {
          firstName: values.firstName.trim(),
          middleName: values.middleName.trim() || null,
          lastName: values.lastName.trim(),
          phone: values.phone.trim() || null,
        },
        {
          // PLAN-009: Profile is a tab — stay on it unless a sign-in or a page sent the player here
          onSuccess: () => {
            if (firstTime || cameFromPage) navigate(next, { replace: true });
            else toast.success("Profile saved");
          },
          onError: (err) =>
            setSaveError(
              apiErrorMessage(err) ||
                (err?.response ? "Couldn't save your profile. Please try again." : "Couldn't reach DGSports — check your connection."),
            ),
        },
      );
    },
    [saveMutation, navigate, next, firstTime, cameFromPage],
  );

  // ── CR-052: the player's own picture (never Google's) ──
  const photoInputRef = useRef(null);
  const uploadPhotoMutation = useUploadPlayerPhoto();
  const removePhotoMutation = useRemovePlayerPhoto();
  const [photoError, setPhotoError] = useState("");

  const handlePickPhoto = useCallback(() => photoInputRef.current?.click(), []);

  // CR-058: the picture is shrunk to ~1024 px in the browser first (a 12 MB camera photo
  // becomes a few hundred KB), then CR-052's checks and upload run on the smaller file
  const [isPreparingPhoto, setIsPreparingPhoto] = useState(false);

  const handlePhotoChange = useCallback(
    async (event) => {
      const file = event.target.files?.[0];
      event.target.value = ""; // picking the same file again still fires
      if (!file) return;
      setPhotoError("");
      if (!PHOTO_TYPES.includes(file.type)) {
        setPhotoError("Pick a JPG, PNG or WebP picture.");
        return;
      }
      setIsPreparingPhoto(true);
      const picture = await resizeImageFile(file).finally(() => setIsPreparingPhoto(false));
      const check = validateImageFile(picture, { maxSizeMB: PHOTO_MAX_MB, allowedTypes: PHOTO_TYPES });
      if (!check.valid) {
        setPhotoError(
          picture.size > PHOTO_MAX_MB * 1024 * 1024
            ? `Pick a picture under ${PHOTO_MAX_MB} MB.`
            : "Pick a JPG, PNG or WebP picture.",
        );
        return;
      }
      uploadPhotoMutation.mutate(picture, {
        onSuccess: () => toast.success("Picture saved"),
        onError: (err) => setPhotoError(photoErrorMessage(err, "Couldn't save your picture. Please try again.")),
      });
    },
    [uploadPhotoMutation],
  );

  const handleRemovePhoto = useCallback(() => {
    setPhotoError("");
    removePhotoMutation.mutate(undefined, {
      onSuccess: () => toast.success("Picture removed"),
      onError: (err) => setPhotoError(photoErrorMessage(err, "Couldn't remove your picture. Please try again.")),
    });
  }, [removePhotoMutation]);

  return {
    signedIn,
    player,
    firstTime,
    next,
    isLoading: signedIn && isLoading,
    isFetching,
    loadError: error && error?.response?.status !== 401 ? error : null,
    refetch,
    form,
    handleSave: form.handleSubmit(handleSave),
    isSaving: saveMutation.isPending,
    saveError,
    // CR-052
    photoUrl: getImageUrl(player?.photoUrl),
    photoInputRef,
    photoAccept: PHOTO_TYPES.join(","),
    handlePickPhoto,
    handlePhotoChange,
    handleRemovePhoto,
    isUploadingPhoto: isPreparingPhoto || uploadPhotoMutation.isPending,
    isRemovingPhoto: removePhotoMutation.isPending,
    photoError,
  };
};

// ── PLAN-009 phase B: the sport card (pickleball level and DUPR) ─────────────

// Mirrors playerSportSchema: all optional; a DUPR rating is 2.000–8.000
const sportSchema = z.object({
  skillLevel: z.enum([NOT_SAID, ...SKILL_LEVELS]),
  duprId: z
    .string()
    .trim()
    .refine((v) => v === "" || /^[A-Za-z0-9]{4,20}$/.test(v), "Enter your DUPR ID as it shows in the DUPR app"),
  duprRating: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d(\.\d{1,3})?$/.test(v), "Enter your rating like 3.512")
    .refine((v) => v === "" || (Number(v) >= 2 && Number(v) <= 8), "DUPR ratings run from 2.000 to 8.000"),
});

const sportForm = (sport) => ({
  skillLevel: sport?.skillLevel || NOT_SAID,
  duprId: sport?.duprId || "",
  duprRating: sport?.duprRating === null || sport?.duprRating === undefined ? "" : sport.duprRating.toFixed(3),
});

/** The pickleball card on Profile: the player's own level and (unverified) DUPR. */
export const useSportCardHooks = () => {
  const { data, isLoading } = useGetPlayerSports();
  const sport = (data?.data?.sports || []).find((s) => s.sport === "Pickleball") || null;
  const saveMutation = useSavePlayerSport();
  const [saveError, setSaveError] = useState("");

  const form = useForm({
    resolver: zodResolver(sportSchema),
    defaultValues: sportForm(null),
    mode: "onTouched",
  });

  const filled = useRef(false);
  useEffect(() => {
    if (!sport || filled.current) return;
    filled.current = true;
    form.reset(sportForm(sport));
  }, [sport, form]);

  const handleSave = useCallback(
    (values) => {
      setSaveError("");
      saveMutation.mutate(
        {
          sport: "Pickleball",
          skillLevel: values.skillLevel === NOT_SAID ? "" : values.skillLevel,
          duprId: values.duprId.trim(),
          duprRating: values.duprRating.trim(),
        },
        {
          onSuccess: (response) => {
            const saved = (response?.data?.sports || []).find((s) => s.sport === "Pickleball");
            form.reset(sportForm(saved));
            toast.success("Saved");
          },
          onError: (err) =>
            setSaveError(apiErrorMessage(err) || "Couldn't save — check your connection and try again."),
        },
      );
    },
    [saveMutation, form],
  );

  return {
    isLoading,
    sport,
    form,
    handleSave: form.handleSubmit(handleSave),
    isSaving: saveMutation.isPending,
    isDirty: form.formState.isDirty,
    saveError,
  };
};
