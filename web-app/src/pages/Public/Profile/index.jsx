import { Camera, CircleAlert, Loader2, Phone, RotateCcw, Save, Trash2 } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";

import { useProfilePageHooks } from "./hooks";
import PublicLayout from "../../../components/layout/PublicLayout";
import ResultState from "../../../components/ResultState";
import Spinner from "../../../components/Spinner";
import CourtBand from "../../../components/CourtBand";
import SignInPrompt from "../../../components/player/SignInPrompt";
import SportCard from "./components/SportCard";
import { PHONE_MAX_LENGTH, PHONE_PLACEHOLDER, formatPhoneOnChange } from "../../../utils/phoneFormat";

const cardStyle = {
  background: "var(--color-surface)",
  border: "1px solid var(--color-line)",
  borderRadius: "var(--radius-card)",
};

const Required = () => <span style={{ color: "var(--color-error)" }}>*</span>;

/** One name field. */
const NameField = ({ control, name, label, required, placeholder, autoComplete }) => (
  <FormField
    control={control}
    name={name}
    render={({ field }) => (
      <FormItem>
        <FormLabel>
          {label} {required ? <Required /> : <span style={{ color: "var(--color-text-muted)" }}>(optional)</span>}
        </FormLabel>
        <FormControl>
          <Input placeholder={placeholder} className="h-11" autoComplete={autoComplete} maxLength={50} {...field} />
        </FormControl>
        <FormMessage />
      </FormItem>
    )}
  />
);

/**
 * `/me/profile` (PLAN-006) — the player's first name, middle name (optional),
 * last name and phone (optional). Shown right after the first Google sign-in, filled in
 * from Google; booking needs it. Later it's "Your profile" in the account menu.
 * CR-052: full width, with the player's own picture beside the form (never Google's).
 */
const ProfilePage = () => {
  const {
    signedIn,
    player,
    firstTime,
    isLoading,
    isFetching,
    loadError,
    refetch,
    form,
    handleSave,
    isSaving,
    saveError,
    photoUrl,
    photoInputRef,
    photoAccept,
    handlePickPhoto,
    handlePhotoChange,
    handleRemovePhoto,
    isUploadingPhoto,
    isRemovingPhoto,
    photoError,
  } = useProfilePageHooks();

  // PLAN-009: Profile is under Settings — a signed-out visitor is asked to sign in here
  if (!signedIn) {
    return (
      <PublicLayout wide>
        <SignInPrompt
          title="Your profile"
          lead="Sign in with Google to set your name, phone and level — the venue sees them on your bookings."
          returnPath="/me/profile"
        />
      </PublicLayout>
    );
  }

  if (isLoading) {
    return (
      <PublicLayout wide>
        <Spinner className="py-24" tip="Loading your profile…" />
      </PublicLayout>
    );
  }

  if (loadError || !player) {
    return (
      <PublicLayout wide>
        <ResultState
          status="error"
          title="Couldn't load your profile"
          description="Check your connection and try again."
          action={
            <Button onClick={() => refetch()} disabled={isFetching}>
              <RotateCcw />
              Try again
            </Button>
          }
        />
      </PublicLayout>
    );
  }

  return (
    <PublicLayout wide>
      <div className="space-y-4">
        <CourtBand
          title={firstTime ? "Complete your profile" : "Your profile"}
          lead={
            firstTime
              ? "We filled in what Google shared. Check your name — the venue sees it on your bookings. A phone number helps them reach you."
              : "The name and phone number on your bookings, and your level for Open Play and tournaments."
          }
        />

        {/* CR-052: the whole width — the picture beside the form on large screens */}
        <div className="p-5 sm:p-6 grid grid-cols-1 gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8" style={cardStyle}>
          {/* The player's own picture, and the Google account it belongs to */}
          <div className="flex flex-col items-center text-center gap-3 lg:pr-8 lg:border-r" style={{ borderColor: "var(--color-line)" }}>
            <Avatar className="size-28">
              {photoUrl && <AvatarImage src={photoUrl} alt="Your picture" className="object-cover" />}
              <AvatarFallback style={{ fontSize: 40, fontWeight: 600 }}>
                {(player.firstName || player.email).charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>

            <input
              ref={photoInputRef}
              type="file"
              accept={photoAccept}
              className="hidden"
              onChange={handlePhotoChange}
            />
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-10"
                onClick={handlePickPhoto}
                disabled={isUploadingPhoto || isRemovingPhoto}
              >
                {isUploadingPhoto ? <Loader2 className="animate-spin" /> : <Camera />}
                {photoUrl ? "Change picture" : "Add a picture"}
              </Button>
              {photoUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-10"
                  onClick={handleRemovePhoto}
                  disabled={isUploadingPhoto || isRemovingPhoto}
                  aria-label="Remove picture"
                >
                  {isRemovingPhoto ? <Loader2 className="animate-spin" /> : <Trash2 />}
                  Remove
                </Button>
              )}
            </div>
            <p className="m-0" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
              JPG, PNG or WebP, up to 5 MB.
            </p>
            {photoError && (
              <p role="alert" className="m-0 flex items-start gap-2 text-left" style={{ fontSize: 13, color: "var(--color-error)" }}>
                <CircleAlert className="size-4 shrink-0 mt-0.5" />
                {photoError}
              </p>
            )}

            <div className="min-w-0 w-full pt-3 border-t" style={{ borderColor: "var(--color-line)" }}>
              <div style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>Signed in with Google</div>
              <div className="truncate" style={{ fontSize: 14, fontWeight: 500, color: "var(--color-text-dark)" }}>
                {player.email}
              </div>
            </div>
          </div>

          <div className="min-w-0">
            <Form {...form}>
              <form onSubmit={handleSave} noValidate className="space-y-5">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <NameField
                  control={form.control}
                  name="firstName"
                  label="First name"
                  required
                  placeholder="e.g., Juan"
                  autoComplete="given-name"
                />
                <NameField
                  control={form.control}
                  name="middleName"
                  label="Middle name"
                  placeholder="e.g., Santos"
                  autoComplete="additional-name"
                />
                <NameField
                  control={form.control}
                  name="lastName"
                  label="Last name"
                  required
                  placeholder="e.g., dela Cruz"
                  autoComplete="family-name"
                />
                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Phone number <span style={{ color: "var(--color-text-muted)" }}>(optional)</span>
                      </FormLabel>
                      <div className="relative">
                        <Phone
                          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                          style={{ color: "var(--color-text-muted)" }}
                        />
                        <FormControl>
                          <Input
                            placeholder={PHONE_PLACEHOLDER}
                            className="h-11 pl-9"
                            inputMode="tel"
                            autoComplete="tel"
                            maxLength={PHONE_MAX_LENGTH}
                            {...field}
                            onChange={(e) => field.onChange(formatPhoneOnChange(e.target.value))}
                          />
                        </FormControl>
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                </div>

                {saveError && (
                  <p role="alert" className="m-0 flex items-start gap-2" style={{ fontSize: 13.5, color: "var(--color-error)" }}>
                    <CircleAlert className="size-4 shrink-0 mt-0.5" />
                    {saveError}
                  </p>
                )}

                <div className="flex md:justify-end">
                  <Button type="submit" size="lg" className="w-full h-12 md:w-auto md:min-w-56" disabled={isSaving}>
                    {isSaving ? <Loader2 className="animate-spin" /> : <Save />}
                    {firstTime ? "Save and continue" : "Save"}
                  </Button>
                </div>
              </form>
            </Form>
          </div>
        </div>

        {/* PLAN-009 phase B: level and DUPR — after the first-sign-in profile is done */}
        {!firstTime && <SportCard />}
      </div>
    </PublicLayout>
  );
};

export default ProfilePage;
