import { Link, Navigate } from "react-router";
import {
  CalendarCheck,
  ChevronRight,
  CreditCard,
  Loader2,
  LocateFixed,
  LogIn,
  Play,
  RotateCcw,
  Store,
  Ticket,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import { useVenuesPageHooks } from "./hooks";
import PublicLayout from "../../../components/layout/PublicLayout";
import DiscoverTabs from "../../../components/layout/DiscoverTabs";
import ResultState from "../../../components/ResultState";
import SearchInput from "../../../components/SearchInput";
import CourtBand, { BandFact } from "../../../components/CourtBand";
import ListSkeleton from "../../../components/ListSkeleton";
import VenueCard from "./components/VenueCard";
import PickChip from "../../../components/PickChip";
import GoogleSignInButton from "../../../components/player/GoogleSignInButton";

const cardStyle = {
  background: "var(--color-surface)",
  border: "1px solid var(--color-line)",
  borderRadius: "var(--radius-card)",
};

const metaStyle = { fontSize: 13, color: "var(--color-text-secondary)" };

/** "Already booked?" — CR-045: a player's bookings are in My games (no Find my booking). */
const FindBookingCard = () => (
  <Link
    to="/me/games"
    className="p-4 flex items-center gap-3"
    style={{ ...cardStyle, textDecoration: "none" }}
  >
    <span
      className="inline-flex items-center justify-center h-10 w-10 shrink-0"
      style={{ background: "var(--color-surface-sunken)", borderRadius: 12 }}
    >
      <Ticket className="h-5 w-5" style={{ color: "var(--color-text-secondary)" }} />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block" style={{ fontSize: 14.5, fontWeight: 600, color: "var(--color-text-dark)" }}>
        Already booked?
      </span>
      <span className="block" style={metaStyle}>
        Your bookings are in My games — pay, start recording, move or cancel there.
      </span>
    </span>
    <ChevronRight className="h-4 w-4 shrink-0" style={{ color: "var(--color-text-muted)" }} />
  </Link>
);

/** CR-035: the three steps, beside the list on wide screens. */
const HOW_IT_WORKS = [
  { icon: LogIn, text: "Sign in with Google — your bookings and game videos stay with your account." },
  { icon: CalendarCheck, text: "Pick a venue, then a day, a court and a time." },
  { icon: CreditCard, text: "Pay online to reserve it — GCash, Maya or a card. No payment at the counter." },
  { icon: Play, text: "At the court, open your booking and tap “I'm at the court — start recording”." },
];

const HowItWorksCard = () => (
  <div className="p-5" style={cardStyle}>
    <h2 className="m-0 mb-3 font-semibold" style={{ fontSize: 14.5, color: "var(--color-text-dark)" }}>
      How booking works
    </h2>
    <ol className="p-0 list-none space-y-3">
      {HOW_IT_WORKS.map(({ icon: Icon, text }) => (
        <li key={text} className="flex items-start gap-3" style={metaStyle}>
          <span
            className="inline-flex items-center justify-center h-8 w-8 shrink-0"
            style={{ background: "var(--color-surface-sunken)", borderRadius: 10 }}
          >
            <Icon className="h-4 w-4" style={{ color: "var(--color-text-secondary)" }} />
          </span>
          <span className="pt-1.5">{text}</span>
        </li>
      ))}
    </ol>
  </div>
);

/**
 * `/book` (CR-030) — "Book a court": the venues taking online bookings. A
 * player picks one and lands on its booking page (`/book/:bookingToken`).
 * CR-035: on wide screens the venues are the left column and "Already booked?"
 * plus how booking works sit beside them; phones keep the one column.
 * PLAN-006: booking needs a Google sign-in, so a signed-out player sees the
 * sign-in first and the venues once signed in.
 */
const VenuesPage = () => {
  const {
    signedIn,
    profileRedirect,
    signInAvailable,
    venues,
    total,
    openToday,
    search,
    handleSearch,
    handleClearSearch,
    filterChips,
    filtersOn,
    handleToggleFilter,
    handleClearFilters,
    handleFollow,
    followPending,
    nearMe,
    locating,
    locationError,
    handleNearMe,
    handleClearNearMe,
    isLoading,
    isFetching,
    loadError,
    refetch,
  } = useVenuesPageHooks();

  if (profileRedirect) return <Navigate to={profileRedirect} replace />;

  return (
    <PublicLayout wide>
      <div className="space-y-4">
        {/* PLAN-009 phase C: Courts | Open Play */}
        <DiscoverTabs />
        {/* PLAN-009 design pass: the court band */}
        <CourtBand
          title="Book a court"
          lead={
            signedIn
              ? "Pick a venue, then a day, a court and a time."
              : "Sign in with Google, then pick a venue, a day, a court and a time."
          }
        >
          {total > 0 && <BandFact>{total === 1 ? "1 venue" : `${total} venues`}</BandFact>}
          {openToday > 0 && <BandFact>{openToday} open today</BandFact>}
        </CourtBand>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6 lg:items-start">
          <div className="space-y-4 min-w-0">
            {isLoading ? (
              <ListSkeleton rows={4} />
            ) : loadError ? (
              <div style={cardStyle}>
                <ResultState
                  status="error"
                  title="Couldn't load the venues"
                  description="Check your connection and try again."
                  action={
                    <Button onClick={() => refetch()} disabled={isFetching}>
                      <RotateCcw />
                      Try again
                    </Button>
                  }
                />
              </div>
            ) : !signInAvailable ? (
              // PLAN-006: no Google sign-in on this server → no online booking
              <div style={cardStyle}>
                <ResultState
                  status="404"
                  icon={<Store className="w-6 h-6" strokeWidth={1.8} />}
                  title="Online booking isn't available right now"
                  description="Please call the venue or book at the front desk."
                />
              </div>
            ) : !signedIn ? (
              <div style={cardStyle}>
                <ResultState
                  status="404"
                  icon={<LogIn className="w-6 h-6" strokeWidth={1.8} />}
                  title="Sign in to book a court"
                  description="Use your Google account. Your bookings and the videos of every game you play are saved to it — find them any time in My games."
                  action={<GoogleSignInButton returnPath="/book" />}
                />
              </div>
            ) : total === 0 ? (
              <div style={cardStyle}>
                <ResultState
                  status="404"
                  title="No venues take online bookings yet"
                  description="Ask your venue's front desk to book a court."
                />
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  {total > 3 && (
                    <div className="sm:max-w-sm sm:flex-1">
                      <SearchInput
                        value={search}
                        onChange={handleSearch}
                        placeholder="Search by venue or place"
                        width="100%"
                      />
                    </div>
                  )}
                  {/* CR-050: sort by distance from the player (their location stays in the browser) */}
                  {total > 1 && (
                    <Button
                      type="button"
                      variant={nearMe ? "default" : "outline"}
                      className="h-10 shrink-0"
                      onClick={nearMe ? handleClearNearMe : handleNearMe}
                      disabled={locating}
                    >
                      {locating ? <Loader2 className="animate-spin" /> : <LocateFixed />}
                      {locating ? "Finding you…" : nearMe ? "Nearest first · Clear" : "Near me"}
                    </Button>
                  )}
                </div>
                {/* PLAN-009 phase B: what the venue is like */}
                {filterChips.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap" role="group" aria-label="Filter venues">
                    {filterChips.map((chip) => (
                      <PickChip
                        key={chip.id}
                        selected={chip.on}
                        onClick={() => handleToggleFilter(chip.id)}
                        className="px-3 h-9 text-[13.5px] whitespace-nowrap"
                      >
                        {chip.label}
                      </PickChip>
                    ))}
                    {filtersOn && (
                      <Button type="button" variant="ghost" className="h-9 shrink-0" onClick={handleClearFilters}>
                        Clear
                      </Button>
                    )}
                  </div>
                )}
                {locationError && (
                  <p className="m-0" style={{ fontSize: 13, color: "var(--color-error)" }}>
                    {locationError}
                  </p>
                )}

                {venues.length === 0 ? (
                  <div style={cardStyle}>
                    <ResultState
                      status="404"
                      title="No venue matches"
                      description={filtersOn ? "Try fewer filters, or another name or place." : "Try another name or place."}
                      action={
                        <Button variant="outline" onClick={handleClearSearch}>
                          Show all venues
                        </Button>
                      }
                    />
                  </div>
                ) : (
                  <ul className="p-0 list-none grid grid-cols-1 gap-3 2xl:grid-cols-2">
                    {venues.map((v) => (
                      <VenueCard key={v.key} v={v} signedIn={signedIn} onFollow={handleFollow} followPending={followPending} />
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>

          {/* Beside the list on wide screens; under it on phones */}
          <div className="space-y-4 min-w-0 lg:sticky lg:top-22">
            <FindBookingCard />
            <div className="hidden lg:block">
              <HowItWorksCard />
            </div>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
};

export default VenuesPage;
