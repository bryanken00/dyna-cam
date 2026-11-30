import { NavLink } from "react-router";
import { GraduationCap, LayoutGrid, Trophy, Users } from "lucide-react";

const TABS = [
  { to: "/book", label: "Courts", icon: LayoutGrid },
  { to: "/open-play", label: "Open Play", icon: Users },
  // PLAN-009 phase E
  { to: "/events", label: "Tournaments", icon: Trophy },
  // PLAN-009 phase F
  { to: "/coaching", label: "Coaching", icon: GraduationCap },
];

/**
 * PLAN-009: Discover's lists on phones — courts, Open Play, tournaments,
 * coaching. The four share the row equally (icon over label), so none is cut
 * off and nothing scrolls sideways. From tablets up the sidebar lists them
 * instead, so this hides.
 */
const DiscoverTabs = () => (
  <nav
    aria-label="Discover"
    className="md:hidden grid grid-cols-4 w-full p-1 gap-1"
    style={{ background: "var(--color-surface-sunken)", borderRadius: 12 }}
  >
    {TABS.map(({ to, label, icon: Icon }) => (
      <NavLink
        key={to}
        to={to}
        end
        className="min-w-0 flex flex-col items-center justify-center gap-1 h-14 px-0.5 rounded-lg"
        style={({ isActive }) => ({
          textDecoration: "none",
          fontSize: 11.5,
          letterSpacing: "-0.01em",
          fontWeight: isActive ? 600 : 500,
          color: isActive ? "var(--color-text-dark)" : "var(--color-text-secondary)",
          background: isActive ? "var(--color-surface)" : "transparent",
          border: isActive ? "1px solid var(--color-line)" : "1px solid transparent",
        })}
      >
        {({ isActive }) => (
          <>
            <Icon className="size-4.5 shrink-0" strokeWidth={isActive ? 2.1 : 1.9} />
            <span className="max-w-full truncate">{label}</span>
          </>
        )}
      </NavLink>
    ))}
  </nav>
);

export default DiscoverTabs;
