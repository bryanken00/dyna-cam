import { Link, NavLink } from "react-router";
import { ChevronsUpDown, LogOut, Settings, UserRound } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { DISCOVER_NAV, PLAYER_RAIL_WIDTH, PLAYER_SIDEBAR_WIDTH, YOU_NAV, isNavActive } from "./playerNav";
import DGMark from "../brand/DGMark";
import Wordmark from "../brand/Wordmark";
import GoogleSignInButton from "../player/GoogleSignInButton";
import { usePlayerSignedIn } from "../../store/playerStore";
import { useGetPlayerMe } from "../../services/requests/public/player";
import { useConfirmSignOut } from "../../hooks/useConfirmSignOut";
import { initials } from "../../utils/playerName";
import { getImageUrl } from "../../utils/upload";
import { decodeHTML } from "../../utils/decode-html";

/** A label on the right of an icon, only when the sidebar is folded. */
const Tip = ({ show, label, children }) =>
  show ? (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  ) : (
    children
  );

const SectionTitle = ({ children, collapsed }) =>
  collapsed ? (
    <div className="mx-3 my-3" style={{ borderTop: "1px solid var(--color-line)" }} />
  ) : (
    <div
      className="px-3 pt-5 pb-1.5"
      style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--color-text-muted)" }}
    >
      {children}
    </div>
  );

/** One place: the Admin portal's nav row, with its 2px accent bar when it's the current one. */
const Item = ({ item, pathname, collapsed }) => {
  const active = isNavActive(item, pathname);
  const Icon = item.icon;
  return (
    <div className="relative">
      {active && !collapsed && (
        <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full" style={{ background: "var(--color-secondary-color)" }} />
      )}
      <Tip show={collapsed} label={item.label}>
        <NavLink to={item.to} className="block no-underline" aria-current={active ? "page" : undefined} aria-label={item.label}>
          <div className={`nav-item${active ? " is-active" : ""}${collapsed ? " justify-center" : ""}`}>
            <Icon className="w-4 h-4 shrink-0" />
            {!collapsed && <span className="text-sm flex-1 truncate">{item.label}</span>}
          </div>
        </NavLink>
      </Tip>
    </div>
  );
};

/** Signed out: why to sign in, and Google's button (the folded rail: just the "G"). */
const SignInCard = ({ collapsed }) =>
  collapsed ? (
    <Tip show label="Sign in with Google">
      <span className="flex justify-center">
        <GoogleSignInButton size="icon" label="" />
      </span>
    </Tip>
  ) : (
    <div
      className="p-3 space-y-2.5"
      style={{ background: "var(--color-surface-sunken)", border: "1px solid var(--color-line)", borderRadius: 12 }}
    >
      <div className="leading-snug">
        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--color-text-dark)" }}>Play with your account</div>
        <div className="mt-0.5" style={{ fontSize: 12, color: "var(--color-text-muted)" }}>
          Book courts, keep your game videos and join Open Play.
        </div>
      </div>
      <GoogleSignInButton size="default" className="w-full" />
    </div>
  );

/**
 * The bottom corner, like the Admin portal's user footer: who's signed in — a
 * menu with Profile, Settings and Sign out — or a card to sign in.
 */
const Account = ({ collapsed }) => {
  const signedIn = usePlayerSignedIn();
  const { data } = useGetPlayerMe();
  const { handleSignOut, isSigningOut } = useConfirmSignOut();
  const player = data?.data?.player;

  if (!signedIn) return <SignInCard collapsed={collapsed} />;

  const name = player?.name ? decodeHTML(player.name) : "Your account";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`w-full flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-(--color-surface-sunken) ${collapsed ? "justify-center" : ""}`}
          aria-label="Account menu"
        >
          <Avatar className="size-8 shrink-0" style={{ border: "1px solid var(--color-line)" }}>
            {player?.photoUrl && <AvatarImage src={getImageUrl(player.photoUrl)} alt="" />}
            <AvatarFallback style={{ fontSize: 12, fontWeight: 600 }}>{initials(player?.name)}</AvatarFallback>
          </Avatar>
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1 text-left leading-tight">
                <span className="block truncate" style={{ fontSize: 13, fontWeight: 600, color: "var(--color-text-dark)" }}>
                  {name}
                </span>
                <span className="block truncate" style={{ fontSize: 11.5, color: "var(--color-text-muted)" }}>
                  {player?.email || ""}
                </span>
              </span>
              <ChevronsUpDown className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--color-text-muted)" }} />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={collapsed ? "right" : "top"} align={collapsed ? "end" : "start"} className="min-w-56">
        {collapsed && player && (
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
          <Link to="/me/profile">
            <UserRound />
            Profile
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

/**
 * PLAN-009: the player app's sidebar, from tablets up — the brand, Discover's
 * four lists, the player's own places (Play, Clubs, Settings), and their
 * account at the bottom. `collapsed` folds it to an icon rail (the top bar's
 * toggle). Phones get the bottom tab bar instead (PlayerTabs.jsx).
 */
const PlayerSidebar = ({ pathname, collapsed = false }) => (
  <aside
    className="hidden md:flex fixed inset-y-0 left-0 z-30 flex-col theme-transition transition-[width] duration-200"
    style={{
      width: collapsed ? PLAYER_RAIL_WIDTH : PLAYER_SIDEBAR_WIDTH,
      background: "var(--color-surface)",
      borderRight: "1px solid var(--color-line)",
    }}
  >
    <Link to="/" className={`shrink-0 flex items-center gap-2.5 pt-5 pb-3 no-underline ${collapsed ? "justify-center px-0" : "px-4"}`}>
      <DGMark size={26} />
      {!collapsed && (
        <span className="min-w-0 leading-tight">
          <span className="block truncate">
            <Wordmark size={15} />
          </span>
          <span className="block truncate" style={{ fontSize: 11.5, color: "var(--color-text-muted)" }}>
            Pickleball
          </span>
        </span>
      )}
    </Link>

    <nav aria-label="Main" className="flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3">
      <SectionTitle collapsed={collapsed}>Discover</SectionTitle>
      <div className="space-y-0.5">
        {DISCOVER_NAV.map((item) => (
          <Item key={item.to} item={item} pathname={pathname} collapsed={collapsed} />
        ))}
      </div>
      <SectionTitle collapsed={collapsed}>You</SectionTitle>
      <div className="space-y-0.5">
        {YOU_NAV.map((item) => (
          <Item key={item.to} item={item} pathname={pathname} collapsed={collapsed} />
        ))}
      </div>
    </nav>

    <div className="shrink-0 px-2 py-2.5" style={{ borderTop: "1px solid var(--color-line)" }}>
      <Account collapsed={collapsed} />
    </div>
  </aside>
);

export default PlayerSidebar;
