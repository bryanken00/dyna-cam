import { Link } from "react-router";
import { ChevronRight, MapPin, RotateCcw, Trophy } from "lucide-react";

import { Button } from "@/components/ui/button";

import { useEventsHooks } from "./hooks";
import CourtBand, { BandFact } from "../../../components/CourtBand";
import DiscoverTabs from "../../../components/layout/DiscoverTabs";
import PublicLayout from "../../../components/layout/PublicLayout";
import ListSkeleton from "../../../components/ListSkeleton";
import ResultState from "../../../components/ResultState";

const card = { background: "var(--color-surface)", border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)" };

/** Where the event stands: on now, registering until …, or registration closed. */
const Status = ({ e }) => {
  if (e.live) {
    return (
      <span className="px-2 py-0.5 rounded-md" style={{ fontSize: 12, fontWeight: 700, background: "var(--color-brand-ball)", color: "var(--color-brand-ink)" }}>
        On now
      </span>
    );
  }
  return (
    <span style={{ fontSize: 12.5, fontWeight: 600, color: e.open ? "var(--color-link)" : "var(--color-text-muted)" }}>
      {e.open ? `Registration open until ${e.closes}` : "Registration closed"}
    </span>
  );
};

/** One event: its dates as a calendar block, name, venue, and a row per division. */
const EventCard = ({ e }) => (
  <li>
    <Link to={e.to} className="press h-full p-4 flex gap-3 sm:gap-4" style={{ ...card, textDecoration: "none" }}>
      <span
        className="w-16 shrink-0 self-start flex flex-col items-center justify-center py-2 rounded-2xl"
        style={{ background: "var(--color-brand-court)", color: "var(--color-brand-on-court)" }}
      >
        <span style={{ fontSize: 11.5, fontWeight: 600, opacity: 0.85 }}>{e.month}</span>
        <span style={{ fontFamily: "var(--font-display)", fontSize: e.days.length > 3 ? 17 : 22, fontWeight: 600, lineHeight: 1.1 }}>
          {e.days}
        </span>
      </span>
      <span className="min-w-0 flex-1 space-y-2">
        <span className="block space-y-1">
          <Status e={e} />
          <span className="block" style={{ fontFamily: "var(--font-display)", fontSize: 17, fontWeight: 600, color: "var(--color-text-dark)", lineHeight: 1.25 }}>
            {e.name}
          </span>
          <span className="flex items-center gap-1.5" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {e.venue}, from {e.weekday}
            </span>
          </span>
        </span>
        {e.divisions.length > 0 && (
          <span className="block rounded-xl overflow-hidden" style={{ border: "1px solid var(--color-line)" }}>
            {e.divisions.map((d, i) => (
              <span
                key={d.name}
                className="flex items-center justify-between gap-3 px-3 py-2"
                style={{ borderTop: i ? "1px solid var(--color-line)" : "none", fontSize: 13 }}
              >
                <span className="min-w-0">
                  <span className="block truncate" style={{ fontWeight: 600, color: "var(--color-text-dark)" }}>
                    {d.name}
                  </span>
                  <span className="block truncate" style={{ fontSize: 12, color: "var(--color-text-muted)" }}>
                    {d.format}, {d.level.toLowerCase()}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block" style={{ fontWeight: 600, color: d.fee === "Free" ? "var(--color-success)" : "var(--color-text-dark)" }}>
                    {d.fee}
                  </span>
                  <span className="block" style={{ fontSize: 12, color: d.spotsLeft > 0 ? "var(--color-text-muted)" : "var(--color-error)" }}>
                    {d.spotsLeft > 0 ? `${d.spotsLeft} places left` : "Full"}
                  </span>
                </span>
              </span>
            ))}
          </span>
        )}
      </span>
      <ChevronRight className="hidden sm:block h-4 w-4 shrink-0 self-center" style={{ color: "var(--color-text-muted)" }} />
    </Link>
  </li>
);

/** `/events` (PLAN-009 phase E) — tournaments to register for or follow. */
const EventsPage = () => {
  const { events, openCount, liveCount, isLoading, isFetching, loadError, refetch } = useEventsHooks();
  return (
    <PublicLayout wide>
      <div className="space-y-5">
        <DiscoverTabs />
        <CourtBand title="Tournaments" lead="Register a team with a partner, then follow the draw and live results.">
          {liveCount > 0 && <BandFact>{liveCount} on now</BandFact>}
          {openCount > 0 && <BandFact>{openCount === 1 ? "1 open for registration" : `${openCount} open for registration`}</BandFact>}
        </CourtBand>
        {isLoading ? (
          <ListSkeleton rows={2} grid />
        ) : loadError ? (
          <div style={card}>
            <ResultState
              status="error"
              title="Couldn't load tournaments"
              description="Check your connection and try again."
              action={
                <Button onClick={() => refetch()} disabled={isFetching}>
                  <RotateCcw />
                  Try again
                </Button>
              }
            />
          </div>
        ) : events.length === 0 ? (
          <div style={card}>
            <ResultState
              status="404"
              icon={<Trophy className="w-6 h-6" strokeWidth={1.8} />}
              title="No tournaments coming up"
              description="Venues add them here when registration opens."
            />
          </div>
        ) : (
          <ul className="m-0 p-0 list-none grid grid-cols-1 gap-3 lg:grid-cols-2">
            {events.map((e) => (
              <EventCard key={e.key} e={e} />
            ))}
          </ul>
        )}
      </div>
    </PublicLayout>
  );
};

export default EventsPage;
