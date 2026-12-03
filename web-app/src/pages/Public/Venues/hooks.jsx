import { useCallback, useMemo, useState } from "react";
import dayjs from "dayjs";
import { toast } from "sonner";

import { apiErrorMessage } from "../../../utils/apiError";
import { decodeHTML } from "../../../utils/decode-html";
import { formatPhoneDisplay } from "../../../utils/phoneFormat";
import { getImageUrl } from "../../../utils/upload";
import { useGetPublicVenues } from "../../../services/requests/public/bookings";
import {
  useGetPlayerFollows,
  useProfileRedirect,
  useToggleFollow,
} from "../../../services/requests/public/player";
import { COURT_SURFACES, VENUE_AMENITIES } from "../../../utils/venueFacts";
import { usePlayerSignedIn } from "../../../store/playerStore";
import { usePageTitle } from "../../../hooks/usePageTitle";

/** "06:00" → "6 AM", "17:30" → "5:30 PM", "24:00" → "midnight", CR-049: "25:00" → "1 AM". */
const clock = (hhmm) => {
  if (hhmm === "24:00") return "midnight";
  const [h, m] = hhmm.split(":").map(Number);
  const time = dayjs("2000-01-01").add(h * 60 + m, "minute");
  return time.format(time.minute() ? "h:mm A" : "h A");
};

/** Today's hours as one line: "Open today 6 AM – 11 PM", or "Closed today". */
const todayText = (hours) =>
  hours ? `Open today ${clock(hours.opensAt)} – ${clock(hours.closesAt)}` : "Closed today";

/** CR-050: km between two points (haversine) — accurate enough for "2.4 km away". */
const distanceKm = (a, b) => {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

/** 0.35 → "350 m away", 2.43 → "2.4 km away", 31.6 → "32 km away". */
const distanceText = (km) =>
  km < 1 ? `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m away` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km away`;

/** PLAN-009 phase B: a venue's courts in a few words — "2 indoor · 1 outdoor · Synthetic". */
const courtFactsText = (v) =>
  [
    v.indoorCourts ? `${v.indoorCourts} indoor` : "",
    v.outdoorCourts ? `${v.outdoorCourts} outdoor` : "",
    (v.surfaces || []).join(", "),
  ]
    .filter(Boolean)
    .join(" · ");

/** The filter chips, in a fixed order: indoor / outdoor, then surfaces, then amenities. */
const FILTERS = [
  { id: "indoor", label: "Indoor", test: (v) => v.indoorCourts > 0 },
  { id: "outdoor", label: "Outdoor", test: (v) => v.outdoorCourts > 0 },
  ...COURT_SURFACES.map((s) => ({ id: `surface:${s}`, label: s, test: (v) => v.surfaces.includes(s) })),
  ...VENUE_AMENITIES.map((a) => ({ id: `amenity:${a}`, label: a, test: (v) => v.amenities.includes(a) })),
];

/** Why the browser didn't give a location → the line under the button. */
const locationProblem = (error) => {
  if (!window.isSecureContext) return "Your location only works on a secure (https) page.";
  if (error?.code === 1) return "Location is blocked — allow it for this site in your browser, then try again.";
  if (error?.code === 3) return "Finding your location took too long — try again.";
  return "Couldn't find your location — try again.";
};

/**
 * `/book` (CR-030): every venue taking online bookings, filtered by what the
 * player types (name or address). Each card opens the venue's booking page.
 * PLAN-006: a signed-out player is asked to sign in with Google first.
 * PLAN-009 phase B: filter chips (indoor / outdoor, surface, amenities), and
 * a Follow toggle on each card.
 */
export const useVenuesPageHooks = () => {
  const [search, setSearch] = useState("");
  const signedIn = usePlayerSignedIn();
  // A first sign-in completes the profile (name, phone) before booking
  const profileRedirect = useProfileRedirect("/book");
  const { data, isLoading, error, refetch, isFetching } = useGetPublicVenues();
  usePageTitle("Discover");
  // PLAN-009 phase B: the venues this player follows (by key)
  const { data: followsData } = useGetPlayerFollows();
  const followed = useMemo(
    () => new Set((followsData?.data?.venues || []).map((v) => v.key)),
    [followsData]
  );
  const followMutation = useToggleFollow();

  const venues = useMemo(
    () =>
      (data?.data?.venues || []).map((v) => ({
        key: v.bookingToken,
        venueKey: v.key,
        to: `/book/${v.bookingToken}`,
        name: decodeHTML(v.name),
        address: decodeHTML(v.address || ""),
        phone: v.phone ? formatPhoneDisplay(v.phone) : "",
        logo: getImageUrl(v.logoUrl),
        courts: v.courtCount === 1 ? "1 court" : `${v.courtCount} courts`,
        today: todayText(v.todayHours),
        openToday: !!v.todayHours,
        // CR-050: Google Maps directions to the venue's pin (null: no pin)
        directionsUrl: v.directionsUrl || null,
        pin: Number.isFinite(v.latitude) && Number.isFinite(v.longitude) ? { latitude: v.latitude, longitude: v.longitude } : null,
        // PLAN-009 phase B: what it's like, and who follows it
        surfaces: v.surfaces || [],
        amenities: v.amenities || [],
        indoorCourts: v.indoorCourts || 0,
        outdoorCourts: v.outdoorCourts || 0,
        courtFacts: courtFactsText(v),
        amenityText: (v.amenities || []).join(" · "),
        followers: v.followers || 0,
        following: followed.has(v.key),
      })),
    [data, followed]
  );

  // ─── PLAN-009 phase B: filters (only the ones some venue matches) ───
  const [filters, setFilters] = useState(() => new Set());
  const filterChips = useMemo(
    () => FILTERS.filter((f) => venues.some(f.test)).map((f) => ({ ...f, on: filters.has(f.id) })),
    [venues, filters]
  );
  const handleToggleFilter = useCallback((id) => {
    setFilters((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const handleClearFilters = useCallback(() => setFilters(new Set()), []);

  const handleFollow = useCallback(
    (venue) =>
      followMutation.mutate(
        { venueKey: venue.venueKey, on: !venue.following },
        {
          onError: (err) =>
            toast.error(apiErrorMessage(err) || (venue.following ? "Couldn't unfollow — please try again." : "Couldn't follow — please try again.")),
        }
      ),
    [followMutation]
  );

  // ─── CR-050: Near me — the browser's location, used only here (never sent to the API) ───
  const [myLocation, setMyLocation] = useState(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");

  const handleNearMe = useCallback(() => {
    if (!navigator.geolocation || !window.isSecureContext) {
      setLocationError(locationProblem(null));
      return;
    }
    setLocating(true);
    setLocationError("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setMyLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        setLocating(false);
      },
      (error) => {
        setLocationError(locationProblem(error));
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 }
    );
  }, []);
  const handleClearNearMe = useCallback(() => {
    setMyLocation(null);
    setLocationError("");
  }, []);

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const active = FILTERS.filter((f) => filters.has(f.id));
    const matching = venues.filter((v) => {
      if (!active.every((f) => f.test(v))) return false;
      if (!words.length) return true;
      const text = `${v.name} ${v.address}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
    if (!myLocation) return matching;
    // Nearest first; venues without a pin last, in their usual order
    return matching
      .map((v) => {
        const km = v.pin ? distanceKm(myLocation, v.pin) : null;
        return { ...v, km, distance: km === null ? "" : distanceText(km) };
      })
      .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
  }, [venues, search, myLocation, filters]);

  return {
    signedIn,
    profileRedirect,
    // Off on this server: nobody can book online (the desk still can)
    signInAvailable: data?.data?.signInAvailable !== false,
    venues: shown,
    total: venues.length,
    // PLAN-009 design pass: the court band's live fact
    openToday: venues.filter((v) => v.openToday).length,
    search,
    handleSearch: setSearch,
    handleClearSearch: () => {
      setSearch("");
      setFilters(new Set());
    },
    filterChips,
    filtersOn: filters.size > 0,
    handleToggleFilter,
    handleClearFilters,
    handleFollow,
    followPending: followMutation.isPending,
    nearMe: !!myLocation,
    locating,
    locationError,
    handleNearMe,
    handleClearNearMe,
    isLoading,
    isFetching,
    loadError: error,
    refetch,
  };
};
