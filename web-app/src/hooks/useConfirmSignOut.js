import { useCallback } from "react";
import { toast } from "sonner";

import { confirm } from "../store/confirmStore";
import { useSignOutPlayer } from "../services/requests/public/player";
import { APP_NAME } from "../components/brand/appName";

/**
 * PLAN-009: Sign out, after asking — the sidebar's account menu, the phone
 * account menu and Settings all sign out this way.
 */
export const useConfirmSignOut = () => {
  const signOut = useSignOutPlayer();

  const handleSignOut = useCallback(async () => {
    const ok = await confirm({
      title: "Sign out",
      description: `Sign out of ${APP_NAME} on this device? Your bookings and games stay with your Google account.`,
      confirmText: "Sign out",
      cancelText: "Stay signed in",
      danger: true,
    });
    if (ok) {
      signOut.mutate(undefined, {
        onError: () => toast.error("Couldn't sign out — check your connection and try again"),
      });
    }
  }, [signOut]);

  return { handleSignOut, isSigningOut: signOut.isPending };
};
