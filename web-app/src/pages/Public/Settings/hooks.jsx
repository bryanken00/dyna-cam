import { useCallback } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

import { usePlayerSignedIn } from "../../../store/playerStore";
import { useThemeStore } from "../../../store/themeStore";
import { useGetPlayerMe } from "../../../services/requests/public/player";
import { useConfirmSignOut } from "../../../hooks/useConfirmSignOut";
import { formatPhoneDisplay } from "../../../utils/phoneFormat";
import { usePageTitle } from "../../../hooks/usePageTitle";

/** The themes, in tap order: Auto → Light → Dark → Auto. */
export const THEME_OPTIONS = [
  { value: "auto", label: "Auto", hint: "Follows your device", icon: Monitor },
  { value: "light", label: "Light", hint: "Always light", icon: Sun },
  { value: "dark", label: "Dark", hint: "Always dark", icon: Moon },
];

/**
 * `/me/settings` (PLAN-009): the player's profile at a glance (Edit profile →
 * `/me/profile`), the theme, and Sign out. The theme works signed out too; it's
 * kept in this browser.
 */
export const useSettingsPageHooks = () => {
  const signedIn = usePlayerSignedIn();
  const { data, isLoading } = useGetPlayerMe();
  const player = data?.data?.player || null;
  usePageTitle("Settings");

  const themeMode = useThemeStore((s) => s.mode);
  const setThemeMode = useThemeStore((s) => s.setMode);
  const { handleSignOut, isSigningOut } = useConfirmSignOut();

  // One row, tap to change: the current theme and the one a tap moves to
  const index = Math.max(0, THEME_OPTIONS.findIndex((o) => o.value === themeMode));
  const currentTheme = THEME_OPTIONS[index];
  const nextTheme = THEME_OPTIONS[(index + 1) % THEME_OPTIONS.length];
  const handleThemeCycle = useCallback(() => setThemeMode(nextTheme.value), [setThemeMode, nextTheme]);

  return {
    signedIn,
    player,
    phone: player?.phone ? formatPhoneDisplay(player.phone) : null,
    isLoading: signedIn && isLoading,
    currentTheme,
    nextTheme,
    handleThemeCycle,
    handleSignOut,
    isSigningOut,
    version: import.meta.env.APP_VERSION,
  };
};
