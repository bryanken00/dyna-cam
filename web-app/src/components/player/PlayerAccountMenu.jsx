import { Link, useLocation } from "react-router";
import { History, LogOut, Settings, UserRound } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import GoogleSignInButton from "./GoogleSignInButton";
import { usePlayerSignedIn } from "../../store/playerStore";
import { useGetPlayerMe } from "../../services/requests/public/player";
import { useConfirmSignOut } from "../../hooks/useConfirmSignOut";
import { initials } from "../../utils/playerName";
import { getImageUrl } from "../../utils/upload";
import { decodeHTML } from "../../utils/decode-html";

/**
 * PLAN-006: the player pages' account corner (the phone top bar). Signed in:
 * their Google photo and a menu (Your profile, My games, Settings, Sign out).
 * Signed out: a small "Sign in" button where the page asks for one
 * (`showSignIn`), nothing elsewhere.
 */
const PlayerAccountMenu = ({ showSignIn = false }) => {
  const signedIn = usePlayerSignedIn();
  const location = useLocation();
  const { data } = useGetPlayerMe();
  const { handleSignOut, isSigningOut } = useConfirmSignOut();
  const player = data?.data?.player;

  if (!signedIn) {
    return showSignIn ? <GoogleSignInButton size="sm" label="Sign in" /> : null;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        // CR-057: a 44 px tap around the picture
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={player ? `Signed in as ${decodeHTML(player.name)}` : "Your account"}
      >
        <Avatar className="size-9">
          {player?.photoUrl && (
            <AvatarImage src={getImageUrl(player.photoUrl)} alt="" />
          )}
          <AvatarFallback style={{ fontSize: 12, fontWeight: 600 }}>
            {initials(player?.name)}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {player && (
          <>
            <DropdownMenuLabel className="font-normal">
              <div className="truncate" style={{ fontSize: 13.5, fontWeight: 600, color: "var(--color-text-dark)" }}>
                {decodeHTML(player.name)}
              </div>
              <div className="truncate" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
                {player.email}
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem asChild>
          <Link to={`/me/profile?next=${encodeURIComponent(`${location.pathname}${location.search}`)}`}>
            <UserRound />
            Your profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/me/games">
            <History />
            My games
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/me/settings">
            <Settings />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={handleSignOut} disabled={isSigningOut}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default PlayerAccountMenu;
