import { useState } from "react";
import dayjs from "dayjs";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";

import { mondayOf } from "../utils/calendar";

const DATE = "YYYY-MM-DD";
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

export const ArrowButton = ({ label, disabled, onClick, children, className = "" }) => (
  <Button
    type="button"
    variant="outline"
    size="icon"
    aria-label={label}
    disabled={disabled}
    onClick={onClick}
    className={`size-9 shrink-0 ${className}`}
  >
    {children}
  </Button>
);

/**
 * A month to pick a day from, Monday first, from `today`'s month on.
 * `isDisabled(day)` greys a day out (past days always are); `countOf(value)`
 * puts up to three dots under a day (e.g. its sessions); `onMonthChange(month)`
 * says which month is showing (a dayjs at its 1st), to load its counts.
 * CR-048 (booking) and PLAN-009 (Open Play's calendar).
 */
const MonthCalendar = ({ date, today, isDisabled, countOf, onPick, onMonthChange }) => {
  const [month, setMonth] = useState(() => dayjs(date || today).startOf("month"));
  const first = mondayOf(month);
  const days = Array.from({ length: 42 }, (_, i) => first.add(i, "day"));
  const weeks = days[35].month() === month.month() ? 6 : 5;
  const atFirstMonth = !month.isAfter(dayjs(today).startOf("month"));
  const showMonth = (next) => {
    setMonth(next);
    onMonthChange?.(next);
  };

  return (
    <div className="w-70">
      <div className="flex items-center justify-between mb-2">
        <ArrowButton label="Previous month" disabled={atFirstMonth} onClick={() => showMonth(month.subtract(1, "month"))}>
          <ChevronLeft />
        </ArrowButton>
        <span style={{ fontSize: 14, fontWeight: 600, color: "var(--color-text-dark)" }}>{month.format("MMMM YYYY")}</span>
        <ArrowButton label="Next month" onClick={() => showMonth(month.add(1, "month"))}>
          <ChevronRight />
        </ArrowButton>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((w) => (
          <span key={w} style={{ fontSize: 11, color: "var(--color-text-muted)" }} className="py-1">
            {w}
          </span>
        ))}
        {days.slice(0, weeks * 7).map((d) => {
          const value = d.format(DATE);
          const inMonth = d.month() === month.month();
          const closed = isDisabled ? isDisabled(d) : false;
          const disabled = value < today || closed;
          const selected = value === date;
          const count = countOf ? countOf(value) : 0;
          return (
            <button
              key={value}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              aria-label={`${d.format("dddd, MMMM D")}${closed && value >= today ? " (closed)" : ""}${count ? `, ${count} session${count === 1 ? "" : "s"}` : ""}`}
              onClick={() => onPick(value)}
              className="h-10 rounded-lg transition-colors disabled:cursor-not-allowed hover:bg-(--color-surface-sunken) flex flex-col items-center justify-center"
              style={{
                fontSize: 13.5,
                fontWeight: selected || value === today ? 600 : 400,
                border: `1px solid ${selected ? "var(--color-text-dark)" : "transparent"}`,
                background: selected ? "var(--color-surface-sunken)" : "transparent",
                color: disabled ? "var(--color-text-muted)" : "var(--color-text-dark)",
                opacity: disabled ? 0.45 : inMonth ? 1 : 0.6,
                textDecoration: value === today ? "underline" : "none",
                textUnderlineOffset: 3,
              }}
            >
              {d.format("D")}
              {countOf && (
                <span className="flex gap-0.5 h-1.5 items-center" aria-hidden="true">
                  {Array.from({ length: Math.min(count, 3) }, (_, i) => (
                    <span key={i} className="size-1 rounded-full" style={{ background: "var(--color-link)" }} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default MonthCalendar;
