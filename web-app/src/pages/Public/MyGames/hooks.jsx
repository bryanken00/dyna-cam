import { useCallback, useMemo, useState } from "react";
import dayjs from "dayjs";

import { usePlayerSignedIn } from "../../../store/playerStore";
import { usePayHold } from "../../../hooks/usePayHold";
import { useInViewOnce } from "../../../hooks/useInViewOnce";
import {
  useGetPlayerFollows,
  useGetPlayerGames,
  useGetPlayerMe,
  useGetRecentVenues,
} from "../../../services/requests/public/player";
import { useGetHostableBookings, useGetMyHosted, useGetMyPlaySpots } from "../../../services/requests/public/openPlay";
import { useGetMyTeams } from "../../../services/requests/public/tournaments";
import { teamLine } from "../../../utils/tournaments";
import { decodeHTML } from "../../../utils/decode-html";
import { formatTimeRange, manilaNowDayjs } from "../../../utils/dynaCam";
import { getImageUrl } from "../../../utils/upload";
import { usePageTitle } from "../../../hooks/usePageTitle";

/** The soonest thing still to play — a booking or an Open Play spot — in a few words, or null. */
const nextUp = (bookings, spots) => {
  const items = [
    ...bookings.map((b) => ({ at: b.startAt, what: `${decodeHTML(b.courtName)} at ${decodeHTML(b.venueName)}` })),
    ...spots.map((s) => ({ at: s.startAt, what: s.title })),
  ].sort((a, b) => (a.at < b.at ? -1 : 1));
  const first = items[0];
  if (!first) return null;
  const when = dayjs(first.at);
  // BUG-036: "today" on Manila time, whatever the phone's zone
  const now = manilaNowDayjs();
  const day = when.isSame(now, "day") ? "today" : when.isSame(now.add(1, "day"), "day") ? "tomorrow" : when.format("ddd, MMM D");
  return `Next: ${first.what}, ${day} at ${when.format("h:mm A")}`;
};

/** PLAN-009 phase B: a venue tile on the Play tab. */
const toTile = (v) => ({
  key: v.key,
  name: decodeHTML(v.name),
  logo: getImageUrl(v.logoUrl),
  to: v.bookingToken ? `/book/${v.bookingToken}` : null,
});

/**
 * `/me/games` (PLAN-006): the signed-in player's game log — bookings still to
 * play, then past ones a page at a time, each with its games and their
 * Google Drive links. PLAN-009 phase B: the Play tab — Book again and
 * Following on top.
 */
export const useMyGamesHooks = () => {
  const signedIn = usePlayerSignedIn();
  const [page, setPage] = useState(1);
  usePageTitle("Play");

  const { data: meData } = useGetPlayerMe();
  const { data, isLoading, isFetching, error, refetch } = useGetPlayerGames(page);
  const log = data?.data || null;
  const pagination = log?.pagination || { page: 1, pages: 0, total: 0 };

  // CR-058: the lower sections load when the player scrolls to them, not with the page
  const [venuesRef, venuesInView] = useInViewOnce();
  const [historyRef, historyInView] = useInViewOnce();

  // PLAN-009 phase B: Book again and Following
  const { data: recentData } = useGetRecentVenues({ enabled: venuesInView });
  const { data: followsData } = useGetPlayerFollows({ enabled: venuesInView });
  const recent = useMemo(() => (recentData?.data?.venues || []).map(toTile), [recentData]);
  const following = useMemo(() => (followsData?.data?.venues || []).map(toTile), [followsData]);
  // PLAN-009 phase C: my Open Play spots still to come
  const { data: spotsData } = useGetMyPlaySpots("upcoming");
  // PLAN-009 phase E: my tournament teams
  const { data: teamsData } = useGetMyTeams();
  const tournamentTeams = useMemo(
    () =>
      (teamsData?.data?.teams || [])
        .filter((t) => t.status !== "Withdrawn" && t.tournament.status !== "Cancelled")
        .map((t) => ({
          key: t.teamCode,
          to: `/events/${t.tournament.key}`,
          tournament: decodeHTML(t.tournament.name),
          team: decodeHTML(t.name),
          division: decodeHTML(t.divisionName),
          line: teamLine(t),
          needsAction: t.status === "Pending" && t.captain && t.paymentStatus === "Unpaid",
        })),
    [teamsData],
  );
  // PLAN-009 phase D: Open Play sessions gone to, with their games
  const { data: pastSpotsData } = useGetMyPlaySpots("past", { enabled: historyInView });
  const playHistory = useMemo(
    () =>
      (pastSpotsData?.data?.spots || []).map((s) => {
        const wins = (s.games || []).filter((g) => g.won === true).length;
        const losses = (s.games || []).filter((g) => g.won === false).length;
        return {
          key: s.signupCode,
          to: `/open-play/${s.session.key}`,
          title: decodeHTML(s.session.title),
          when: dayjs(s.session.startAt).format("ddd, MMM D"),
          where: decodeHTML(s.session.venueName),
          status: s.status,
          games: s.games || [],
          record: wins + losses ? `${wins}W ${losses}L` : "",
        };
      }),
    [pastSpotsData],
  );
  const playSpots = useMemo(
    () =>
      (spotsData?.data?.spots || []).map((s) => ({
        key: s.signupCode,
        to: `/open-play/${s.session.key}`,
        title: decodeHTML(s.session.title),
        startAt: s.session.startAt,
        when: `${dayjs(s.session.startAt).format("ddd, MMM D")}, ${formatTimeRange(s.session.startAt, s.session.endAt)}`,
        where: decodeHTML(s.session.venueName),
        live: s.session.state === "Live",
        pending: s.status === "Pending",
        // PLAN-009: asked to join a player-hosted session; the host hasn't answered
        waiting: s.status === "Requested" ? decodeHTML(s.session.host || "the host") : "",
      })),
    [spotsData],
  );

  // PLAN-009: Open Play I host on my bookings, and whether a booking could host one.
  // CR-058: both need a booking still to come (hosting is on one, and cancelling it cancels
  // the session), so a player with none doesn't ask. Past page 1 the log has no upcoming
  // list; what was loaded stays on screen.
  const hasUpcoming = (log?.upcoming || []).length > 0;
  const { data: hostedData } = useGetMyHosted({ enabled: hasUpcoming });
  const { data: hostableData } = useGetHostableBookings({ enabled: hasUpcoming });
  const hosting = useMemo(
    () =>
      (hostedData?.data?.sessions || [])
        .filter((s) => s.state === "Scheduled" || s.state === "Live")
        .map((s) => ({
          key: s.key,
          to: `/open-play/${s.key}`,
          title: decodeHTML(s.title),
          when: `${dayjs(s.startAt).format("ddd, MMM D")}, ${formatTimeRange(s.startAt, s.endAt)}`,
          where: decodeHTML(s.venueName),
          live: s.state === "Live",
          taken: s.taken,
          capacity: s.capacity,
          requests: s.requests || 0,
        })),
    [hostedData],
  );
  const canHost = (hostableData?.data?.bookings || []).length > 0;

  const handleOlder = useCallback(() => setPage((p) => p + 1), []);
  const handleNewer = useCallback(() => setPage((p) => Math.max(1, p - 1)), []);

  // CR-057: "Pay ₱X by h:mm" on a booking still waiting for payment (the whole order)
  const { payHold, isPayingHold, payError } = usePayHold();

  return {
    signedIn,
    player: meData?.data?.player || null,
    payHold,
    isPayingHold,
    payError,
    // Upcoming ones come with page 1 only
    upcoming: page === 1 ? log?.upcoming || [] : [],
    past: log?.past || [],
    recent,
    following,
    venuesRef,
    // Until seen, the section stays on the page (empty) so it can be scrolled to
    venuesLoaded: venuesInView,
    playSpots,
    playHistory,
    historyRef,
    historyLoaded: historyInView,
    tournamentTeams,
    hosting,
    canHost,
    // PLAN-009 design pass: the court band's "Next" fact
    nextUp: nextUp(
      page === 1 ? log?.upcoming || [] : [],
      playSpots.filter((s) => !s.waiting),
    ),
    page,
    pages: pagination.pages,
    totalPast: pagination.total,
    isLoading: signedIn && isLoading,
    isFetching,
    // BUG-036: a failed refresh keeps the games on screen (BUG-023) — the error page is
    // only for a first load that failed
    loadError: !log && error && error?.response?.status !== 401 ? error : null,
    reconnecting: Boolean(log && error) && error?.response?.status !== 401,
    refetch,
    handleOlder,
    handleNewer,
  };
};
