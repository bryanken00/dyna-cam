import { Link } from "react-router";
import { ChevronRight, LogOut, Mail, Phone, UserRound } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { THEME_OPTIONS, useSettingsPageHooks } from "./hooks";
import PublicLayout from "../../../components/layout/PublicLayout";
import CourtBand from "../../../components/CourtBand";
import SectionLabel from "../../../components/SectionLabel";
import GoogleSignInButton from "../../../components/player/GoogleSignInButton";
import { APP_NAME } from "../../../components/brand/appName";
import { initials } from "../../../utils/playerName";
import { getImageUrl } from "../../../utils/upload";
import { decodeHTML } from "../../../utils/decode-html";

const cardStyle = {
  background: "var(--color-surface)",
  border: "1px solid var(--color-line)",
  borderRadius: "var(--radius-card)",
};

/** A muted fact under the player's name: an icon and a line. */
const Fact = ({ icon: Icon, children }) => (
  <span className="flex items-center gap-1.5 min-w-0" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
    <Icon className="size-3.5 shrink-0" style={{ color: "var(--color-text-muted)" }} />
    <span className="truncate">{children}</span>
  </span>
);

/** Signed in: who they are, and Edit profile. Signed out: sign in to have one. */
const ProfileCard = ({ signedIn, player, phone, isLoading }) => {
  if (!signedIn) {
    return (
      <div className="p-5 flex flex-col gap-4 sm:flex-row sm:items-center" style={cardStyle}>
        <span
          className="inline-flex items-center justify-center shrink-0 size-12 rounded-full"
          style={{ background: "var(--color-surface-sunken)", border: "1px solid var(--color-line)", color: "var(--color-text-muted)" }}
        >
          <UserRound className="size-5.5" strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <div style={{ fontSize: 15, fontWeight: 600, color: "var(--color-text-dark)" }}>You're not signed in</div>
          <div className="mt-0.5" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
            Sign in with Google to set your name, phone and level, and to book a court.
          </div>
        </div>
        <GoogleSignInButton returnPath="/me/settings" size="default" />
      </div>
    );
  }

  if (isLoading || !player) {
    return (
      <div className="p-5 flex items-center gap-4" style={cardStyle}>
        <Skeleton className="size-14 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3.5 w-56" />
        </div>
      </div>
    );
  }

  return (
    <Link
      to="/me/profile"
      className="group p-5 flex items-center gap-4 no-underline transition-colors hover:bg-(--color-surface-sunken)"
      style={cardStyle}
    >
      <Avatar className="size-14 shrink-0" style={{ border: "1px solid var(--color-line)" }}>
        {player.photoUrl && <AvatarImage src={getImageUrl(player.photoUrl)} alt="" />}
        <AvatarFallback style={{ fontSize: 17, fontWeight: 600 }}>{initials(player.name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="truncate" style={{ fontSize: 16, fontWeight: 600, color: "var(--color-text-dark)" }}>
          {decodeHTML(player.name)}
        </div>
        <div className="flex flex-col gap-1 sm:flex-row sm:gap-4">
          <Fact icon={Mail}>{player.email}</Fact>
          <Fact icon={Phone}>{phone || "No phone number yet"}</Fact>
        </div>
      </div>
      <span
        className="hidden sm:inline-flex items-center gap-1 shrink-0"
        style={{ fontSize: 13.5, fontWeight: 500, color: "var(--color-link)" }}
      >
        Edit profile
        <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" />
      </span>
      <ChevronRight className="sm:hidden size-5 shrink-0" style={{ color: "var(--color-text-muted)" }} />
    </Link>
  );
};

/**
 * The theme: one row showing the current one — each tap moves to the next
 * (Auto → Light → Dark → Auto), with three dots marking where it is.
 */
const ThemeRow = ({ current, next, onCycle }) => {
  const Icon = current.icon;
  return (
    <button
      type="button"
      onClick={onCycle}
      aria-label={`Theme: ${current.label}. Tap for ${next.label}.`}
      className="press w-full p-4 flex items-center gap-3 text-left transition-colors hover:bg-(--color-surface-sunken) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={cardStyle}
    >
      <span
        key={current.value}
        className="inline-flex items-center justify-center shrink-0 size-11 rounded-xl animate-in fade-in zoom-in-75 duration-200"
        style={{ background: "var(--color-surface-sunken)", border: "1px solid var(--color-line)", color: "var(--color-link)" }}
      >
        <Icon className="size-5" strokeWidth={1.8} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block" style={{ fontSize: 14.5, fontWeight: 600, color: "var(--color-text-dark)" }}>
          Theme: {current.label}
        </span>
        <span className="block truncate" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
          {current.hint} · tap for {next.label}
        </span>
      </span>
      <span className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
        {THEME_OPTIONS.map((option) => (
          <span
            key={option.value}
            className="rounded-full transition-all duration-200"
            style={{
              width: option.value === current.value ? 18 : 6,
              height: 6,
              background: option.value === current.value ? "var(--color-link)" : "var(--color-line)",
            }}
          />
        ))}
      </span>
    </button>
  );
};

/**
 * `/me/settings` (PLAN-009) — the player's profile, the theme and their
 * account. In the sidebar and the phone tab bar where Profile used to be.
 */
const SettingsPage = () => {
  const { signedIn, player, phone, isLoading, currentTheme, nextTheme, handleThemeCycle, handleSignOut, isSigningOut, version } =
    useSettingsPageHooks();

  return (
    <PublicLayout
      wide
      footer={
        <>
          {APP_NAME}
          {version ? ` · version ${version}` : ""}
        </>
      }
    >
      <div className="space-y-8">
        <CourtBand title="Settings" lead="Your profile, how the app looks, and your account." />

        <section>
          <SectionLabel>Profile</SectionLabel>
          <ProfileCard signedIn={signedIn} player={player} phone={phone} isLoading={isLoading} />
        </section>

        <section>
          <SectionLabel>Appearance</SectionLabel>
          <ThemeRow current={currentTheme} next={nextTheme} onCycle={handleThemeCycle} />
          <p className="m-0 mt-2.5" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
            Saved in this browser.
          </p>
        </section>

        {signedIn && (
          <section>
            <SectionLabel>Account</SectionLabel>
            <div className="p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between" style={cardStyle}>
              <div className="min-w-0">
                <div style={{ fontSize: 14.5, fontWeight: 600, color: "var(--color-text-dark)" }}>Sign out</div>
                <div className="mt-0.5" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                  {player?.email
                    ? `Signed in with Google as ${player.email}.`
                    : "Signed in with Google."}{" "}
                  Your bookings and games stay with your account.
                </div>
              </div>
              <Button
                variant="outline"
                onClick={handleSignOut}
                disabled={isSigningOut}
                className="shrink-0"
                style={{ color: "var(--color-error)" }}
              >
                <LogOut />
                Sign out
              </Button>
            </div>
          </section>
        )}
      </div>
    </PublicLayout>
  );
};

export default SettingsPage;
