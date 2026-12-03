import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import MonthCalendar, { ArrowButton } from "./MonthCalendar";
import { mondayOf } from "../utils/calendar";
import PickChip from "./PickChip";

const DATE = "YYYY-MM-DD";

/** "November 2026", or "Nov – Dec 2026" when a week spans two months. */
const weekLabel = (start) => {
  const end = start.add(6, "day");
  if (start.month() === end.month()) return start.format("MMMM YYYY");
  if (start.year() === end.year())
    return `${start.format("MMM")} – ${end.format("MMM YYYY")}`;
  return `${start.format("MMM YYYY")} – ${end.format("MMM YYYY")}`;
};

/**
 * CR-048: the player's date picker (book a court, move a booking) now that any
 * day ahead can be booked — one week at a time (Monday to Sunday) with ‹ › and
 * a Calendar button that opens a month view to jump further. Past days and the
 * venue's closed weekdays can't be picked. Props: `{ date, today, openDays, onPick }`
 * (`openDays`: weekday numbers, 0 = Sunday).
 */
const BookingDatePicker = ({ date, today, openDays, onPick }) => {
  const open = new Set(openDays || []);
  const isOpenDay = (d) => open.has(d.day());

  // The week shown follows the picked date; ‹ › move it without picking
  const [view, setView] = useState(() => ({
    date,
    start: mondayOf(date || today),
  }));
  if (view.date !== date) setView({ date, start: mondayOf(date || today) });
  const start = view.start;
  const showWeek = (next) => setView({ date, start: next });

  const [calendarOpen, setCalendarOpen] = useState(false);
  const atFirstWeek = !start.isAfter(mondayOf(today));

  return (
    <div>
      {/* CR-057: the week arrows sit up here, so the seven days get the full width
          (beside them each day was ~25 px on a 360 px phone and "Today" spilled over) */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span
          className="min-w-0"
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: "var(--color-text-dark)",
          }}
        >
          {weekLabel(start)}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <ArrowButton
            label="Previous week"
            className="size-11 sm:size-9"
            disabled={atFirstWeek}
            onClick={() => showWeek(start.subtract(7, "day"))}
          >
            <ChevronLeft />
          </ArrowButton>
          <ArrowButton
            label="Next week"
            className="size-11 sm:size-9"
            onClick={() => showWeek(start.add(7, "day"))}
          >
            <ChevronRight />
          </ArrowButton>
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Pick from a calendar"
                className="h-11 min-w-11 sm:h-9"
              >
                <CalendarDays />
                <span className="hidden sm:inline">Calendar</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto p-3">
              <MonthCalendar
                date={date}
                today={today}
                isDisabled={(d) => !isOpenDay(d)}
                onPick={(value) => {
                  onPick(value);
                  setCalendarOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* ≥ 38 px a day so "Today" and "Closed" fit; a phone narrower than ~340 px
          scrolls the week sideways rather than squeezing it */}
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <div className="grid min-w-max grid-cols-[repeat(7,minmax(38px,1fr))] gap-1 sm:min-w-0 sm:gap-2">
          {Array.from({ length: 7 }, (_, i) => start.add(i, "day")).map((d) => {
            const value = d.format(DATE);
            const past = value < today;
            const closed = !isOpenDay(d);
            const selected = value === date;
            // CR-057: the picked day is filled like a picked hour (its small lines in the
            // chip's own white, not grey on blue)
            const tone = (color) => (selected ? "inherit" : color);
            return (
              <PickChip
                key={value}
                selected={selected}
                strong
                tick={false}
                disabled={past || closed}
                onClick={() => onPick(value)}
                label={d.format("dddd, MMMM D")}
                className="w-full min-w-0 px-0 py-2.5 flex flex-col items-center gap-0.5"
              >
                <span
                  style={{
                    fontSize: 11,
                    lineHeight: "14px",
                    color: tone("var(--color-text-secondary)"),
                  }}
                >
                  {value === today ? "Today" : d.format("ddd")}
                </span>
                <span
                  style={{ fontSize: 17, lineHeight: "22px", fontWeight: 600 }}
                >
                  {d.format("D")}
                </span>
                <span
                  style={{
                    fontSize: 11,
                    lineHeight: "14px",
                    color: tone("var(--color-text-muted)"),
                  }}
                >
                  {closed && !past ? "Closed" : d.format("MMM")}
                </span>
              </PickChip>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default BookingDatePicker;
