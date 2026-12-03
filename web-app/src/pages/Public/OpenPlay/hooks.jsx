import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dayjs from "dayjs";

import { decodeHTML } from "../../../utils/decode-html";
import { formatPeso, manilaNow } from "../../../utils/dynaCam";
import { levelFits, levelRange, spotsText } from "../../../utils/openPlay";
import { getImageUrl } from "../../../utils/upload";
import {
  OPEN_PLAY_PAGE_DAYS,
  useGetOpenPlayPages,
  useGetOpenPlaySessions,
} from "../../../services/requests/public/openPlay";
import { useGetPlayerSports } from "../../../services/requests/public/player";
import { usePageTitle } from "../../../hooks/usePageTitle";

const DATE = "YYYY-MM-DD";
/** How far ahead the strip and the calendar go. */
const MAX_DAYS = 365;

/** "Today" / "Tomorrow" / "Saturday, Nov 30" — a day's heading in the list. */
const dayHeading = (date, today) => {
  const diff = dayjs(date).diff(dayjs(today), "day");
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return dayjs(date).format("dddd, MMM D");
};

/** Sessions per day ("YYYY-MM-DD" → n). */
const countByDay = (sessions) => {
  const counts = new Map();
  for (const s of sessions) {
    const d = s.startAt.slice(0, 10);
    counts.set(d, (counts.get(d) || 0) + 1);
  }
  return counts;
};

/**
 * `/open-play` (PLAN-009 phase C): Open Play sessions at every venue, by day,
 * optionally only the ones that fit the player's level. Phase F: `/coaching`
 * is the same list of clinics (kind "Clinic").
 *
 * The day strip has no end: it loads four more weeks as it scrolls (up to a
 * year). The Calendar shows a month with a dot per session and jumps to any
 * day. With no day picked, the list is every session loaded so far, and
 * "Show later dates" loads the next four weeks.
 */
export const useOpenPlayListHooks = ({ kind = "OpenPlay" } = {}) => {
  const today = manilaNow().date;
  usePageTitle(kind === "Clinic" ? "Coaching" : "Open Play");
  const [day, setDay] = useState(null); // null = everything loaded so far
  const [myLevelOnly, setMyLevelOnly] = useState(false);
  const pages = useGetOpenPlayPages({ from: today, kind, maxDays: MAX_DAYS });
  const {
    data,
    isLoading,
    error,
    refetch,
    isFetching,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = pages;
  const { data: sportsData } = useGetPlayerSports();
  const myLevel =
    (sportsData?.data?.sports || []).find((s) => s.sport === "Pickleball")
      ?.skillLevel || null;

  const loadedDays = (data?.pages?.length || 1) * OPEN_PLAY_PAGE_DAYS;
  const loadedUntil = dayjs(today).add(loadedDays, "day").format(DATE); // exclusive
  const rawSessions = useMemo(
    () => (data?.pages || []).flatMap((p) => p.data?.sessions || []),
    [data],
  );

  const all = useMemo(
    () =>
      rawSessions.map((s) => ({
        key: s.key,
        to: `/open-play/${s.key}`,
        date: s.startAt.slice(0, 10),
        start: dayjs(s.startAt).format("h:mm"),
        meridiem: dayjs(s.startAt).format("A"),
        end: dayjs(s.endAt).format("h:mm A"),
        live: s.state === "Live",
        title: decodeHTML(s.title),
        // PLAN-009 phase F
        coach: s.coachName ? decodeHTML(s.coachName) : "",
        club: s.club ? decodeHTML(s.club.name) : "",
        // PLAN-009: hosted by a player on their own booking
        host: s.host ? decodeHTML(s.host.firstName) : "",
        venue: decodeHTML(s.venue.name),
        logo: getImageUrl(s.venue.logoUrl),
        courts: decodeHTML(s.courts),
        level: levelRange(s.minLevel, s.maxLevel),
        fits: levelFits(myLevel, s.minLevel, s.maxLevel),
        taken: s.spotsTaken,
        capacity: s.capacity,
        spots: spotsText(s.spotsLeft),
        full: s.spotsLeft <= 0,
        fee: s.pricePerHead > 0 ? formatPeso(s.pricePerHead) : "Free",
      })),
    [rawSessions, myLevel],
  );

  // ─── The day strip: every loaded day, a month marker on each 1st ───
  const counts = useMemo(() => countByDay(rawSessions), [rawSessions]);
  const days = Array.from({ length: loadedDays }, (_, i) => {
    const d = dayjs(today).add(i, "day");
    const value = d.format(DATE);
    return {
      value,
      weekday: i === 0 ? "Today" : d.format("ddd"),
      number: d.format("D"),
      month: d.format("MMM"),
      count: counts.get(value) || 0,
    };
  });
  // The strip goes month by month: each month's name stays at its left edge while it scrolls
  const months = [];
  for (const d of days) {
    const last = months[months.length - 1];
    if (last && last.key === d.value.slice(0, 7)) last.days.push(d);
    else months.push({ key: d.value.slice(0, 7), label: d.month, year: d.value.slice(0, 4), days: [d] });
  }

  // A day picked past what's loaded (from the calendar): load up to it
  const wantedPast = day && day >= loadedUntil;
  useEffect(() => {
    if (wantedPast && hasNextPage && !isFetchingNextPage) fetchNextPage();
  }, [wantedPast, hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Scrolling near the strip's end loads the next four weeks
  const stripRef = useRef(null);
  const endRef = useRef(null);
  useEffect(() => {
    const root = stripRef.current;
    const end = endRef.current;
    if (!root || !end || typeof IntersectionObserver === "undefined")
      return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && hasNextPage && !isFetchingNextPage)
          fetchNextPage();
      },
      { root, rootMargin: "0px 300px 0px 0px" },
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // The picked day's tile scrolls into view (a calendar jump, or after loading up to it)
  useEffect(() => {
    if (!day || !stripRef.current) return;
    const tile = stripRef.current.querySelector(`[data-day="${day}"]`);
    tile?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [day, loadedDays]);

  const handleScrollStrip = useCallback((direction) => {
    const strip = stripRef.current;
    if (strip)
      strip.scrollBy({
        left: direction * strip.clientWidth * 0.8,
        behavior: "smooth",
      });
  }, []);

  // ─── The calendar: a month's sessions for its dots ───
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() =>
    dayjs(today).startOf("month"),
  );
  const monthFrom = calendarMonth.isBefore(dayjs(today))
    ? today
    : calendarMonth.format(DATE);
  const monthDays =
    calendarMonth.endOf("month").diff(dayjs(monthFrom), "day") + 1;
  const { data: monthData } = useGetOpenPlaySessions({
    from: monthFrom,
    days: Math.max(1, Math.min(31, monthDays)),
    kind,
    enabled: calendarOpen,
  });
  const monthCounts = useMemo(
    () => countByDay(monthData?.data?.sessions || []),
    [monthData],
  );
  const lastDay = dayjs(today)
    .add(MAX_DAYS - 1, "day")
    .format(DATE);

  const handleCalendarOpen = (open) => {
    setCalendarOpen(open);
    if (open) setCalendarMonth(dayjs(day || today).startOf("month"));
  };
  const handleCalendarPick = useCallback((value) => {
    setDay(value);
    setCalendarOpen(false);
  }, []);

  // ─── The list ───
  const shown = all.filter(
    (s) => (!day || s.date === day) && (!myLevelOnly || s.fits),
  );
  const groups = [];
  for (const s of shown) {
    const last = groups[groups.length - 1];
    if (last && last.date === s.date) last.sessions.push(s);
    else
      groups.push({
        date: s.date,
        heading: dayHeading(s.date, today),
        sessions: [s],
      });
  }
  const weekEnd = dayjs(today).add(7, "day").format(DATE);

  return {
    months,
    day,
    dayLabel: day ? dayHeading(day, today) : "",
    handleDay: (value) =>
      setDay((current) => (current === value ? null : value)),
    handleAllDays: () => setDay(null),
    stripRef,
    endRef,
    handleScrollStrip,
    loadingMoreDays: isFetchingNextPage,
    // Calendar
    today,
    lastDay,
    calendarOpen,
    handleCalendarOpen,
    handleCalendarPick,
    handleCalendarMonth: setCalendarMonth,
    calendarCount: (value) => monthCounts.get(value) || 0,
    myLevel,
    myLevelOnly,
    handleMyLevel: () => setMyLevelOnly((v) => !v),
    groups,
    shownCount: shown.length,
    total: all.length,
    loadedUntilLabel: dayjs(loadedUntil).subtract(1, "day").format("MMM D"),
    weekCount: all.filter((s) => s.date < weekEnd).length,
    todayCount: all.filter((s) => s.date === today).length,
    liveCount: all.filter((s) => s.live).length,
    hasMore: Boolean(hasNextPage),
    handleMore: () => fetchNextPage(),
    // Waiting on the first four weeks, or on the weeks a far-off picked day is in
    isLoading: isLoading || Boolean(wantedPast && hasNextPage),
    isFetching,
    loadError: error,
    refetch,
  };
};
