import { Link } from "react-router";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Loader2,
  MapPin,
  Megaphone,
  RotateCcw,
  Signal,
  UserRound,
  Users,
  UsersRound,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { useOpenPlayListHooks } from "./hooks";
import CourtBand, { BandFact } from "../../../components/CourtBand";
import DiscoverTabs from "../../../components/layout/DiscoverTabs";
import PublicLayout from "../../../components/layout/PublicLayout";
import ListSkeleton from "../../../components/ListSkeleton";
import MonthCalendar, { ArrowButton } from "../../../components/MonthCalendar";
import PaddleRack from "../../../components/PaddleRack";
import ResultState from "../../../components/ResultState";
import SectionLabel from "../../../components/SectionLabel";

const card = { background: "var(--color-surface)", border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)" };
const meta = { fontSize: 13, color: "var(--color-text-secondary)" };
const icon = "h-3.5 w-3.5 shrink-0";

const COPY = {
  OpenPlay: {
    title: "Open Play",
    lead: "Join a session, show up, and the venue puts you in games with players near your level.",
    none: "No Open Play coming up",
    noneHint: "Check back soon, or book a court for your group.",
  },
  // PLAN-009 phase F: the same list, of coached clinics
  Clinic: {
    title: "Coaching",
    lead: "Clinics with a coach — drills, strategy and games for your level.",
    none: "No clinics coming up",
    noneHint: "Check back soon.",
  },
};

/** A day tile: weekday over the date's number, and a dot per session that day (up to 3). */
const DayTile = ({ d, selected, onPick }) => (
  <button
    data-day={d.value}
    type="button"
    onClick={() => onPick(d.value)}
    aria-pressed={selected}
    aria-label={`${d.weekday} ${d.number}, ${d.count} session${d.count === 1 ? "" : "s"}`}
    className="press shrink-0 w-[58px] h-[74px] flex flex-col items-center justify-center gap-0.5 rounded-2xl"
    style={{
      background: selected ? "var(--color-brand-court)" : "var(--color-surface)",
      color: selected ? "var(--color-brand-on-court)" : d.count ? "var(--color-text-dark)" : "var(--color-text-muted)",
      border: `1px solid ${selected ? "var(--color-brand-court)" : "var(--color-line)"}`,
    }}
  >
    <span style={{ fontSize: 11.5, fontWeight: 500, opacity: 0.8 }}>{d.weekday}</span>
    <span style={{ fontFamily: "var(--font-display)", fontSize: 22, fontWeight: 600, lineHeight: 1 }}>{d.number}</span>
    <span className="flex gap-[3px] h-1.5 items-center">
      {Array.from({ length: Math.min(d.count, 3) }, (_, i) => (
        <span key={i} className="size-1.5 rounded-full" style={{ background: selected ? "var(--color-brand-ball)" : "var(--color-link)" }} />
      ))}
    </span>
  </button>
);

/**
 * A month's short name, standing on end at the start of its days. It sticks to
 * the strip's left edge while that month scrolls by, until the next month's
 * name pushes it out; the tiles slide under it.
 */
const MonthMarker = ({ label, year }) => (
  // Fixed to the tiles' size: upright text sized by percentages grows to the screen's height.
  // It sticks inside the strip's phone padding; the shadow covers tiles passing under that 16px.
  <span
    aria-hidden="true"
    className="sticky left-0 z-10 shrink-0 w-7 h-[74px] pr-1.5"
    style={{ background: "var(--color-canvas)", boxShadow: "-16px 0 0 0 var(--color-canvas)" }}
  >
    <span
      className="flex items-center justify-center w-5.5 h-[74px] rounded-lg"
      style={{ background: "var(--color-brand-blue-soft)", color: "var(--color-link)" }}
    >
      <span style={{ writingMode: "vertical-rl", transform: "rotate(180deg)", fontSize: 11, fontWeight: 700, letterSpacing: "0.04em", lineHeight: 1, whiteSpace: "nowrap" }}>
        {label} <span style={{ fontWeight: 500, opacity: 0.75 }}>{year}</span>
      </span>
    </span>
  </span>
);

/** One session: its start time, what it is, where, the paddle rack, the fee. */
const SessionCard = ({ s }) => (
  <li>
    <Link to={s.to} className="press p-4 flex gap-4" style={{ ...card, textDecoration: "none" }}>
      <span className="w-16 shrink-0 text-center pt-0.5">
        <span className="block" style={{ fontFamily: "var(--font-display)", fontSize: 22, fontWeight: 600, lineHeight: 1, color: "var(--color-text-dark)" }}>
          {s.start}
        </span>
        <span className="block mt-1" style={{ fontSize: 11.5, fontWeight: 600, color: "var(--color-text-muted)" }}>
          {s.meridiem}
        </span>
        {s.live && (
          <span
            className="inline-block mt-2 px-1.5 rounded"
            style={{ fontSize: 11, fontWeight: 700, background: "var(--color-brand-ball)", color: "var(--color-brand-ink)" }}
          >
            On now
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1 space-y-1.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate" style={{ fontFamily: "var(--font-display)", fontSize: 16.5, fontWeight: 600, color: "var(--color-text-dark)" }}>
            {s.title}
          </span>
          <span className="shrink-0" style={{ fontSize: 14, fontWeight: 600, color: s.fee === "Free" ? "var(--color-success)" : "var(--color-text-dark)" }}>
            {s.fee}
          </span>
        </span>
        <span className="flex items-center gap-1.5" style={meta}>
          <MapPin className={icon} />
          <span className="truncate">
            {s.venue} — until {s.end}
          </span>
        </span>
        <span className="flex items-center gap-x-4 gap-y-1 flex-wrap" style={meta}>
          <span className="inline-flex items-center gap-1.5">
            <Signal className={icon} />
            {s.level}
          </span>
          {s.coach && (
            <span className="inline-flex items-center gap-1.5">
              <GraduationCap className={icon} />
              {s.coach}
            </span>
          )}
          {s.club && (
            <span className="inline-flex items-center gap-1.5">
              <UsersRound className={icon} />
              {s.club} members
            </span>
          )}
          {s.host && (
            <span className="inline-flex items-center gap-1.5">
              <UserRound className={icon} />
              Hosted by {s.host}
            </span>
          )}
        </span>
        <span className="flex items-center gap-3 pt-1">
          <PaddleRack taken={s.taken} capacity={s.capacity} />
          <span style={{ fontSize: 12.5, fontWeight: 600, color: s.full ? "var(--color-error)" : "var(--color-text-secondary)" }}>{s.spots}</span>
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 self-center" style={{ color: "var(--color-text-muted)" }} />
    </Link>
  </li>
);

/**
 * `/open-play` (PLAN-009 phase C) — drop-in sessions: show up, get put in
 * games with players of your level. Phase F: `/coaching` (kind "Clinic").
 * Design pass: the court band, a week of day tiles, the week grouped by day,
 * and each session's places as a paddle rack.
 */
const OpenPlayPage = ({ kind = "OpenPlay" }) => {
  const copy = COPY[kind];
  const {
    months,
    day,
    dayLabel,
    handleDay,
    handleAllDays,
    stripRef,
    endRef,
    handleScrollStrip,
    loadingMoreDays,
    today,
    lastDay,
    calendarOpen,
    handleCalendarOpen,
    handleCalendarPick,
    handleCalendarMonth,
    calendarCount,
    myLevel,
    myLevelOnly,
    handleMyLevel,
    groups,
    shownCount,
    total,
    loadedUntilLabel,
    weekCount,
    todayCount,
    liveCount,
    hasMore,
    handleMore,
    isLoading,
    isFetching,
    loadError,
    refetch,
  } = useOpenPlayListHooks({ kind });

  return (
    <PublicLayout wide>
      <div className="space-y-5">
        <DiscoverTabs />
        <CourtBand title={copy.title} lead={copy.lead}>
          {liveCount > 0 && <BandFact>{liveCount} on now</BandFact>}
          {todayCount > 0 && <BandFact>{todayCount} today</BandFact>}
          {weekCount > 0 && <BandFact>{weekCount} this week</BandFact>}
          {/* PLAN-009: a player hosts Open Play on their own booking of 3 hours or more */}
          {kind === "OpenPlay" && (
            <Link
              to="/open-play/host"
              className="press inline-flex items-center gap-2 px-3.5 h-8 rounded-full"
              style={{ background: "var(--color-brand-ball)", color: "var(--color-brand-ink)", fontSize: 13, fontWeight: 600, textDecoration: "none" }}
            >
              <Megaphone className="size-3.5" />
              Host Open Play
            </Link>
          )}
        </CourtBand>

        {/* PLAN-009: an endless day strip (four more weeks as it scrolls) and a month calendar */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <ArrowButton label="Earlier days" className="hidden md:inline-flex" onClick={() => handleScrollStrip(-1)}>
              <ChevronLeft />
            </ArrowButton>
            <div
              ref={stripRef}
              className="flex-1 min-w-0 flex items-start gap-2 overflow-x-auto pb-1 -mx-4 px-4 md:mx-0 md:px-0 scroll-smooth"
              style={{ scrollbarWidth: "none" }}
              role="group"
              aria-label="Day"
            >
              {months.map((m) => (
                <div key={m.key} className="flex items-start gap-2 shrink-0" role="group" aria-label={`${m.label} ${m.year}`}>
                  <MonthMarker label={m.label} year={m.year} />
                  {m.days.map((d) => (
                    <DayTile key={d.value} d={d} selected={day === d.value} onPick={handleDay} />
                  ))}
                </div>
              ))}
              <span ref={endRef} className="shrink-0 w-[58px] h-[74px] flex items-center justify-center" aria-hidden="true">
                {loadingMoreDays && <Loader2 className="size-5 animate-spin" style={{ color: "var(--color-text-muted)" }} />}
              </span>
            </div>
            <ArrowButton label="Later days" className="hidden md:inline-flex" onClick={() => handleScrollStrip(1)}>
              <ChevronRight />
            </ArrowButton>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Popover open={calendarOpen} onOpenChange={handleCalendarOpen}>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" className="h-10 rounded-full">
                  <CalendarDays />
                  Calendar
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto p-3">
                <MonthCalendar
                  date={day}
                  today={today}
                  isDisabled={(d) => d.format("YYYY-MM-DD") > lastDay}
                  countOf={calendarCount}
                  onMonthChange={handleCalendarMonth}
                  onPick={handleCalendarPick}
                />
              </PopoverContent>
            </Popover>
            {day && (
              <button
                type="button"
                onClick={handleAllDays}
                className="press inline-flex items-center gap-2 h-10 px-3.5 rounded-full"
                style={{ fontSize: 13.5, fontWeight: 500, background: "var(--color-surface)", color: "var(--color-text-secondary)", border: "1px solid var(--color-line)" }}
              >
                All days
              </button>
            )}
          {myLevel && (
            <button
              type="button"
              onClick={handleMyLevel}
              aria-pressed={myLevelOnly}
              className="press inline-flex items-center gap-2 h-10 px-3.5 rounded-full"
              style={{
                fontSize: 13.5,
                fontWeight: 500,
                background: myLevelOnly ? "var(--color-brand-blue-soft)" : "var(--color-surface)",
                color: myLevelOnly ? "var(--color-brand-blue)" : "var(--color-text-secondary)",
                border: `1px solid ${myLevelOnly ? "var(--color-brand-blue)" : "var(--color-line)"}`,
              }}
            >
              <Signal className="h-4 w-4" />
              Fits my level ({myLevel})
            </button>
          )}
          </div>
        </div>

        {isLoading ? (
          <ListSkeleton rows={4} grid />
        ) : loadError ? (
          <div style={card}>
            <ResultState
              status="error"
              title={`Couldn't load ${copy.title}`}
              description="Check your connection and try again."
              action={
                <Button onClick={() => refetch()} disabled={isFetching}>
                  <RotateCcw />
                  Try again
                </Button>
              }
            />
          </div>
        ) : shownCount === 0 ? (
          <div style={card}>
            <ResultState
              status="404"
              icon={<Users className="w-6 h-6" strokeWidth={1.8} />}
              title={day ? `Nothing on ${dayLabel === "Today" || dayLabel === "Tomorrow" ? dayLabel.toLowerCase() : dayLabel}` : total ? "Nothing at your level yet" : copy.none}
              description={
                day
                  ? "Pick another day, or open the calendar to see which days have sessions."
                  : total
                    ? "Turn off the level filter to see every session."
                    : `${copy.noneHint} Nothing through ${loadedUntilLabel} so far.`
              }
              action={
                !day && hasMore && (
                  <Button variant="outline" onClick={handleMore} disabled={loadingMoreDays}>
                    {loadingMoreDays && <Loader2 className="animate-spin" />}
                    Show later dates
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <>
            {groups.map((g) => (
              <section key={g.date}>
                <SectionLabel>{g.heading}</SectionLabel>
                <ul className="m-0 p-0 list-none grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {g.sessions.map((s) => (
                    <SessionCard key={s.key} s={s} />
                  ))}
                </ul>
              </section>
            ))}
            {/* With no day picked: everything loaded so far, then the next four weeks */}
            {!day && hasMore && (
              <div className="flex flex-col items-center gap-2 pt-2">
                <span style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>Showing sessions through {loadedUntilLabel}</span>
                <Button variant="outline" onClick={handleMore} disabled={loadingMoreDays}>
                  {loadingMoreDays && <Loader2 className="animate-spin" />}
                  Show later dates
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </PublicLayout>
  );
};

export default OpenPlayPage;
