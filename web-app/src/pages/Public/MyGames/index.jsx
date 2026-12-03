import { Link } from "react-router";
import {
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  PlayCircle,
  RotateCcw,
} from "lucide-react";
import dayjs from "dayjs";

import { Button } from "@/components/ui/button";

import { useMyGamesHooks } from "./hooks";
import VenueShortcuts from "./components/VenueShortcuts";
import PlaySpots from "./components/PlaySpots";
import HostingSessions from "./components/HostingSessions";
import PlayHistory from "./components/PlayHistory";
import MyTournaments from "./components/MyTournaments";
import PublicLayout from "../../../components/layout/PublicLayout";
import ResultState from "../../../components/ResultState";
import SectionLabel from "../../../components/SectionLabel";
import CourtBand, { BandFact } from "../../../components/CourtBand";
import Spinner from "../../../components/Spinner";
import StatusDot from "../../../components/StatusDot";
import SignInPrompt from "../../../components/player/SignInPrompt";
import PayHoldButton from "../../../components/player/PayHoldButton";
import { decodeHTML } from "../../../utils/decode-html";
import {
  BOOKING_STATUS_TONE,
  PLAYER_BOOKING_STATUS_LABEL,
  PLAYER_GAME_STATUS_LABEL,
  SESSION_STATUS_TONE,
  formatPeso,
} from "../../../utils/dynaCam";

const cardStyle = {
  background: "var(--color-surface)",
  border: "1px solid var(--color-line)",
  borderRadius: "var(--radius-card)",
};

const when = (startAt, endAt) => {
  const start = dayjs(startAt);
  return `${start.format("ddd, MMM D, YYYY")} · ${start.format("h:mm A")} – ${dayjs(endAt).format("h:mm A")}`;
};

/**
 * BUG-027: the booking's page in this app — the API sends only its full link
 * (…/booking/<manageToken>), which may be another origin. → "/booking/<token>", or null.
 */
const bookingPath = (bookingUrl) => {
  const token = String(bookingUrl || "").split(/[?#]/)[0].split("/").filter(Boolean).pop();
  return token ? `/booking/${encodeURIComponent(token)}` : null;
};

/** One booking and its games. */
/**
 * CR-057: a booking still waiting for payment shows "Pay ₱X by h:mm" with a countdown
 * (`booking.pay`; it pays the whole order). `onPay`, `isPaying`, `payError`, `onExpired`
 * come from the page's hook.
 */
const BookingCard = ({ booking, onPay, isPaying, payError, onExpired }) => (
  <div className="p-4 space-y-3" style={cardStyle}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div style={{ fontSize: 15, fontWeight: 600, color: "var(--color-text-dark)" }}>
          {decodeHTML(booking.courtName)} · {decodeHTML(booking.venueName)}
        </div>
        <div style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
          {when(booking.startAt, booking.endAt)}
        </div>
      </div>
      <StatusDot tone={BOOKING_STATUS_TONE[booking.status]}>
        {PLAYER_BOOKING_STATUS_LABEL[booking.status] || booking.status}
      </StatusDot>
    </div>

    {booking.games.length > 0 && (
      <ul className="m-0 p-0 list-none space-y-2">
        {booking.games.map((game) => (
          <li
            key={game.gameUrl}
            className="p-3 flex flex-wrap items-center justify-between gap-2"
            style={{
              background: "var(--color-surface-sunken)",
              border: "1px solid var(--color-line)",
              borderRadius: 12,
            }}
          >
            <div className="min-w-0">
              <div style={{ fontSize: 13.5, fontWeight: 500, color: "var(--color-text-dark)" }}>
                Game · {dayjs(game.startAt).format("h:mm A")} – {dayjs(game.endAt).format("h:mm A")}
              </div>
              <StatusDot tone={SESSION_STATUS_TONE[game.status]}>
                {PLAYER_GAME_STATUS_LABEL[game.status] || game.status}
              </StatusDot>
            </div>
            <div className="flex flex-wrap gap-2">
              {game.driveUrl ? (
                <Button asChild size="sm">
                  <a href={game.driveUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink />
                    Open in Google Drive
                  </a>
                </Button>
              ) : (
                <Button asChild size="sm" variant="outline">
                  <a href={game.gameUrl}>
                    <PlayCircle />
                    Game page
                  </a>
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    )}

    {booking.pay ? (
      <div className="space-y-1.5">
        <PayHoldButton
          pay={booking.pay}
          onPay={() => onPay?.(booking.pay.manageToken)}
          isPaying={isPaying}
          onExpired={onExpired}
        />
        {payError ? (
          <p className="m-0" role="alert" style={{ fontSize: 13, color: "var(--color-error)" }}>
            {payError}
          </p>
        ) : null}
      </div>
    ) : null}

    <div className="flex items-center justify-between gap-3">
      <span style={{ fontSize: 13, color: "var(--color-text-muted)" }}>
        {booking.price > 0 ? formatPeso(booking.price) : "Free"}
      </span>
      <Button asChild size="sm" variant="ghost">
        {bookingPath(booking.bookingUrl) ? (
          <Link to={bookingPath(booking.bookingUrl)}>Booking details</Link>
        ) : (
          <a href={booking.bookingUrl}>Booking details</a>
        )}
      </Button>
    </div>
  </div>
);

/**
 * `/me/games` (PLAN-006) — the signed-in player's game log: bookings still to
 * play, then everything before (a page at a time), each with its games and
 * their Google Drive folders. Signed out: a sign-in prompt.
 */
const MyGamesPage = () => {
  const {
    signedIn,
    player,
    upcoming,
    past,
    recent,
    following,
    venuesRef,
    venuesLoaded,
    playSpots,
    playHistory,
    historyRef,
    historyLoaded,
    tournamentTeams,
    hosting,
    canHost,
    nextUp,
    page,
    pages,
    totalPast,
    isLoading,
    isFetching,
    loadError,
    reconnecting,
    refetch,
    handleOlder,
    handleNewer,
    payHold,
    isPayingHold,
    payError,
  } = useMyGamesHooks();

  if (!signedIn) {
    return (
      <PublicLayout wide>
        <SignInPrompt
          title="Your games"
          lead="Sign in to see your bookings, the courts you've played and the video of every game."
          returnPath="/me/games"
        />
      </PublicLayout>
    );
  }

  if (isLoading) {
    return (
      <PublicLayout wide>
        <Spinner className="py-24" tip="Loading your games…" />
      </PublicLayout>
    );
  }

  if (loadError) {
    return (
      <PublicLayout wide>
        <ResultState
          status="error"
          title="Couldn't load your games"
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

  const empty = upcoming.length === 0 && totalPast === 0;

  return (
    <PublicLayout wide>
      <div className="space-y-6">
        {/* BUG-036: a refresh failed — the games stay as they were while the page retries */}
        {reconnecting && (
          <p role="status" className="m-0 inline-flex items-center gap-2" style={{ fontSize: 13, color: "var(--color-text-muted)" }}>
            <Loader2 className="size-4 animate-spin" />
            Reconnecting…
          </p>
        )}
        {/* PLAN-009 design pass: the court band, with what's next */}
        <CourtBand title="Play" lead={player ? `Your games, spots and teams — ${player.email}` : "Your games, spots and teams."}>
          {nextUp && <BandFact>{nextUp}</BandFact>}
        </CourtBand>

        <HostingSessions hosting={hosting} canHost={canHost} />
        <PlaySpots spots={playSpots} />
        <MyTournaments teams={tournamentTeams} />
        {/* CR-058: loads when scrolled to; once loaded, an empty one takes no room */}
        <div ref={venuesRef} className={venuesLoaded ? "space-y-6 empty:hidden" : "space-y-6"}>
          <VenueShortcuts recent={recent} following={following} />
        </div>

        {empty ? (
          <div className="p-6" style={cardStyle}>
            <ResultState
              status="404"
              icon={<CalendarDays className="w-6 h-6" strokeWidth={1.8} />}
              title="No games yet"
              description="Book a court and your booking shows here, then the videos of each game you play."
              action={
                <Button asChild>
                  <Link to="/book">
                    <CalendarPlus />
                    Book a court
                  </Link>
                </Button>
              }
            />
          </div>
        ) : (
          <>
            {upcoming.length > 0 && (
              <section>
                <SectionLabel>Coming up</SectionLabel>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {upcoming.map((b) => (
                    <BookingCard
                      key={b.bookingCode}
                      booking={b}
                      onPay={payHold}
                      isPaying={isPayingHold}
                      payError={b.pay ? payError : ""}
                      onExpired={refetch}
                    />
                  ))}
                </div>
              </section>
            )}

            {past.length > 0 && (
              <section>
                <SectionLabel>Played and past</SectionLabel>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {past.map((b) => (
                    <BookingCard key={b.bookingCode} booking={b} />
                  ))}
                </div>
              </section>
            )}

            {pages > 1 && (
              <div className="flex items-center justify-between gap-3">
                <Button variant="outline" size="sm" onClick={handleNewer} disabled={page <= 1 || isFetching}>
                  <ChevronLeft />
                  Newer
                </Button>
                <span style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
                  Page {page} of {pages}
                </span>
                <Button variant="outline" size="sm" onClick={handleOlder} disabled={page >= pages || isFetching}>
                  Older
                  <ChevronRight />
                </Button>
              </div>
            )}
          </>
        )}
        <div ref={historyRef} className={historyLoaded ? "empty:hidden" : undefined}>
          <PlayHistory sessions={playHistory} />
        </div>
      </div>
    </PublicLayout>
  );
};

export default MyGamesPage;
