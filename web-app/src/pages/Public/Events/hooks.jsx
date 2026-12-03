import { useMemo } from "react";
import dayjs from "dayjs";

import { decodeHTML } from "../../../utils/decode-html";
import { formatPeso } from "../../../utils/dynaCam";
import { levelRange } from "../../../utils/openPlay";
import { useGetTournaments } from "../../../services/requests/public/tournaments";
import { usePageTitle } from "../../../hooks/usePageTitle";

/** "12" / "12–13" / "30–2" — the days of an event, under its month. */
const dayRange = (start, end) => {
  const a = dayjs(start);
  const b = dayjs(end);
  return a.isSame(b, "day") ? a.format("D") : `${a.format("D")}–${b.format("D")}`;
};

/**
 * `/events` (PLAN-009 phase E): tournaments at every venue — registration open
 * first, then the ones closed or under way.
 */
export const useEventsHooks = () => {
  const { data, isLoading, error, refetch, isFetching } = useGetTournaments();
  usePageTitle("Tournaments");
  const events = useMemo(
    () =>
      (data?.data?.tournaments || []).map((t) => ({
        key: t.key,
        to: `/events/${t.key}`,
        name: decodeHTML(t.name),
        month: dayjs(t.startDate).format("MMM"),
        days: dayRange(t.startDate, t.endDate),
        weekday: dayjs(t.startDate).format("dddd"),
        closes: dayjs(t.registrationClosesAt).format("MMM D"),
        venue: decodeHTML(t.venue.name),
        open: t.registrationOpen,
        live: t.status === "Live",
        divisions: t.divisions.map((d) => ({
          name: decodeHTML(d.name),
          level: levelRange(d.minLevel, d.maxLevel),
          format: d.teamSize === 2 ? "Doubles" : "Singles",
          fee: d.entryFee > 0 ? formatPeso(d.entryFee) : "Free",
          spotsLeft: d.spotsLeft,
        })),
      })),
    [data],
  );
  return {
    events,
    openCount: events.filter((e) => e.open).length,
    liveCount: events.filter((e) => e.live).length,
    isLoading,
    isFetching,
    loadError: error,
    refetch,
  };
};
