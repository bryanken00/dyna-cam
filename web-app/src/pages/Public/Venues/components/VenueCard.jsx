import { useState } from "react";
import { Link } from "react-router";
import {
  Car,
  ChevronRight,
  Clock,
  Heart,
  LayoutGrid,
  Lightbulb,
  LocateFixed,
  Lock,
  MapPin,
  Navigation,
  ShoppingBag,
  ShowerHead,
  Snowflake,
  Toilet,
  Users,
  Utensils,
} from "lucide-react";

const AMENITY_ICON = {
  Parking: Car,
  Showers: ShowerHead,
  Lockers: Lock,
  Restrooms: Toilet,
  Food: Utensils,
  "Pro shop": ShoppingBag,
  Lights: Lightbulb,
  Aircon: Snowflake,
};

const meta = { fontSize: 13, color: "var(--color-text-secondary)" };
const icon = "h-3.5 w-3.5 shrink-0";

/** A small outlined fact about the courts: "2 indoor", "Synthetic". */
const Chip = ({ children }) => (
  <span
    className="inline-flex items-center h-6 px-2 rounded-md"
    style={{ fontSize: 12, fontWeight: 500, color: "var(--color-text-secondary)", border: "1px solid var(--color-line)" }}
  >
    {children}
  </span>
);

/**
 * PLAN-009 design pass: one venue on Discover → Courts. The card opens its
 * booking page; Follow and Directions are their own buttons beside it. Court
 * facts are chips, amenities are icons (named for screen readers and on hover).
 */
const VenueCard = ({ v, signedIn, onFollow, followPending }) => {
  // Re-keys the heart so it pops each time it changes
  const [pops, setPops] = useState(0);
  const courtChips = [
    v.indoorCourts ? `${v.indoorCourts} indoor` : null,
    v.outdoorCourts ? `${v.outdoorCourts} outdoor` : null,
    ...v.surfaces,
  ].filter(Boolean);

  return (
    <li
      className="flex items-stretch"
      style={{ background: "var(--color-surface)", border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)" }}
    >
      <Link to={v.to} className="press flex-1 min-w-0 p-4 flex gap-4 rounded-l-[var(--radius-card)]" style={{ textDecoration: "none" }}>
        <span
          className="inline-flex items-center justify-center h-16 w-16 shrink-0 overflow-hidden rounded-2xl"
          style={{ background: "var(--color-brand-blue-soft)" }}
        >
          {v.logo ? (
            // CR-058: a set size (the 64 px tile) so the list doesn't jump as logos arrive; off-screen ones wait
            <img
              src={v.logo}
              alt=""
              width={64}
              height={64}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-contain p-2"
            />
          ) : (
            <span style={{ fontFamily: "var(--font-display)", fontSize: 26, fontWeight: 700, color: "var(--color-brand-blue)" }}>
              {v.name.charAt(0).toUpperCase()}
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1 space-y-1.5">
          <span className="block truncate" style={{ fontFamily: "var(--font-display)", fontSize: 17, fontWeight: 600, color: "var(--color-text-dark)" }}>
            {v.name}
          </span>
          {v.address && (
            <span className="flex items-start gap-1.5" style={meta}>
              <MapPin className={`${icon} mt-0.5`} />
              <span className="line-clamp-1">{v.address}</span>
            </span>
          )}
          <span className="flex items-center gap-x-4 gap-y-1 flex-wrap" style={meta}>
            <span className="inline-flex items-center gap-1.5" style={v.openToday ? undefined : { color: "var(--color-text-muted)" }}>
              <span className="inline-block size-2 rounded-full" style={{ background: v.openToday ? "var(--color-success)" : "var(--color-line)" }} />
              <Clock className={`${icon} sr-only`} />
              {v.today}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <LayoutGrid className={icon} />
              {v.courts}
            </span>
            {v.distance && (
              <span className="inline-flex items-center gap-1.5" style={{ fontWeight: 600, color: "var(--color-link)" }}>
                <LocateFixed className={icon} />
                {v.distance}
              </span>
            )}
            {v.followers > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <Users className={icon} />
                {v.followers}
              </span>
            )}
          </span>
          {(courtChips.length > 0 || v.amenities.length > 0) && (
            <span className="flex items-center gap-1.5 flex-wrap pt-0.5">
              {courtChips.map((c) => (
                <Chip key={c}>{c}</Chip>
              ))}
              {v.amenities.map((a) => {
                const Icon = AMENITY_ICON[a];
                return Icon ? (
                  <span
                    key={a}
                    title={a}
                    className="inline-flex items-center justify-center size-6 rounded-md"
                    style={{ background: "var(--color-surface-sunken)", color: "var(--color-text-secondary)" }}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sr-only">{a}</span>
                  </span>
                ) : null;
              })}
            </span>
          )}
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 self-center" style={{ color: "var(--color-text-muted)" }} />
      </Link>

      <span className="flex flex-col items-center justify-center gap-1 px-2" style={{ borderLeft: "1px solid var(--color-line)" }}>
        {signedIn && (
          <button
            type="button"
            onClick={() => {
              setPops((n) => n + 1);
              onFollow(v);
            }}
            disabled={followPending}
            aria-pressed={v.following}
            aria-label={v.following ? `Unfollow ${v.name}` : `Follow ${v.name}`}
            className="press inline-flex items-center justify-center size-10 rounded-lg disabled:opacity-60"
            style={{ color: v.following ? "var(--color-error)" : "var(--color-text-muted)" }}
          >
            <Heart key={pops} className={`h-5 w-5${pops ? " heart-pop" : ""}`} fill={v.following ? "currentColor" : "none"} />
          </button>
        )}
        {v.directionsUrl && (
          <a
            href={v.directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="press inline-flex items-center justify-center size-10 rounded-lg"
            style={{ color: "var(--color-link)" }}
            aria-label={`Directions to ${v.name} (Google Maps)`}
            title="Directions"
          >
            <Navigation className="h-5 w-5" />
          </a>
        )}
      </span>
    </li>
  );
};

export default VenueCard;
