import { Link } from "react-router";
import { CircleCheck, Pencil, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import SetupSection from "../../CourtSetup/components/SetupSection";
import DescriptionList from "../../../../../components/DescriptionList";
import { decodeHTML } from "../../../../../utils/decode-html";
import {
  WEEKDAY_NAMES,
  WEEKDAY_SHORT,
  WEEK_ORDER,
  formatDays,
  formatHour,
  formatMinutes,
  formatPeso,
  formatSlotHour,
  hourMinutes,
} from "../../../../../utils/dynaCam";

/**
 * CR-049: open hours no rate covers (so they can't be booked) — e.g. the late
 * hours past midnight, priced by their real day and time. → ["Mon 12 AM – 1 AM (next day)", …]
 */
const unpricedHours = (hours, rates) => {
  const covered = (weekday, minute) =>
    rates.some(
      (r) =>
        r.daysOfWeek.includes(weekday) &&
        hourMinutes(r.startTime) <= minute &&
        minute < hourMinutes(r.endTime),
    );
  const gaps = [];
  for (const day of WEEK_ORDER) {
    const h = hours.find((x) => x.dayOfWeek === day);
    if (!h) continue;
    let from = null;
    const close = hourMinutes(h.closesAt);
    for (let m = hourMinutes(h.opensAt); m <= close; m += 60) {
      const free =
        m < close && !covered((day + Math.floor(m / 1440)) % 7, m % 1440);
      if (free && from === null) from = m;
      if (!free && from !== null) {
        const hhmm = (x) => `${String(x / 60).padStart(2, "0")}:00`;
        gaps.push(
          `${WEEKDAY_SHORT[day]} ${formatSlotHour(hhmm(from))} – ${formatHour(hhmm(m))}`,
        );
        from = null;
      }
    }
  }
  return gaps;
};

/**
 * CR-060: what each missing piece means and how to fix it — the API's
 * `onlineBooking.checks` keys, in its order.
 */
const BOOKING_CHECKS = {
  venueActive: {
    what: "The venue is Inactive",
    fix: "Make it Active with Edit venue at the top of this page.",
  },
  bookingLink: {
    what: "Online booking is off",
    fix: "Turn it on under Online booking.",
  },
  activeCourt: {
    what: "No Active court",
    fix: "Add one with Add court at the top of this page, or make one Active under Courts.",
  },
  openingHours: {
    what: "No opening hours",
    fix: "Add them with Edit on this card.",
  },
  prices: {
    what: "No prices",
    fix: "Add a price per hour with Edit on this card.",
  },
  onlinePayment: {
    what: "Online payment isn't set up for your company",
    fix: "Players pay online to book, so add your Xendit keys in Payments → Online payment.",
    link: { to: "/admin/dyna-cam/payments", label: "Open Payments" },
  },
  playerSignIn: {
    what: "Player sign-in with Google isn't set up on the server",
    fix: "Players sign in to book. Ask DGSports to turn it on.",
  },
};

/** CR-060: can players book this venue online — and if not, what's missing. */
const OnlineBookingStatus = ({ status, canOpenPayments }) => {
  if (!status) return null;
  if (status.ready) {
    return (
      <div
        role="status"
        className="mb-5 flex items-start gap-2.5 px-3.5 py-3"
        style={{
          borderRadius: 10,
          border: "1px solid var(--color-line)",
          background: "var(--color-surface-sunken)",
        }}
      >
        <CircleCheck
          className="size-4.5 shrink-0 mt-0.5"
          style={{ color: "var(--color-success)" }}
        />
        <div style={{ fontSize: 13.5, color: "var(--color-text-dark)" }}>
          <div className="font-semibold">
            Players can book this venue online
          </div>
          <div style={{ color: "var(--color-text-secondary)" }}>
            It&apos;s listed in the DGSports app.
          </div>
        </div>
      </div>
    );
  }
  const missing = status.checks.filter((c) => !c.ok && BOOKING_CHECKS[c.key]);
  return (
    <div
      role="status"
      className="mb-5 flex items-start gap-2.5 px-3.5 py-3"
      style={{
        borderRadius: 10,
        border: "1px solid var(--color-line)",
        background: "var(--color-surface-sunken)",
      }}
    >
      <TriangleAlert
        className="size-4.5 shrink-0 mt-0.5"
        style={{ color: "var(--color-warning)" }}
      />
      <div
        className="min-w-0"
        style={{ fontSize: 13.5, color: "var(--color-text-dark)" }}
      >
        <div className="font-semibold">
          Players can&apos;t book this venue online yet
        </div>
        <div style={{ color: "var(--color-text-secondary)" }}>
          It isn&apos;t listed in the DGSports app until these are done:
        </div>
        <ul className="m-0 mt-2 pl-4 space-y-1.5" style={{ listStyle: "disc" }}>
          {missing.map(({ key }) => {
            const { what, fix, link } = BOOKING_CHECKS[key];
            return (
              <li key={key}>
                <span className="font-medium">{what}.</span>{" "}
                <span style={{ color: "var(--color-text-secondary)" }}>
                  {fix}
                </span>
                {link && canOpenPayments ? (
                  <>
                    {" "}
                    <Link
                      to={link.to}
                      className="font-medium hover:underline"
                      style={{ color: "var(--color-link)" }}
                    >
                      {link.label}
                    </Link>
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
};

const Muted = ({ children }) => (
  <p
    className="m-0"
    style={{ fontSize: 13.5, color: "var(--color-text-muted)" }}
  >
    {children}
  </p>
);

const Heading = ({ children }) => (
  <h3
    className="m-0 mb-2 font-semibold"
    style={{ fontSize: 13.5, color: "var(--color-text-dark)" }}
  >
    {children}
  </h3>
);

/**
 * PLAN-003: a summary of the venue's booking rules, opening hours and hourly
 * rates; Edit opens BookingSettingsFormDrawer. CR-060: first, whether players can
 * book the venue online, and what's missing if not.
 */
const BookingRulesSection = ({
  settings,
  canWrite,
  canOpenPayments,
  onEdit,
}) => {
  const byDay = new Map(settings.hours.map((h) => [h.dayOfWeek, h]));
  const gaps =
    settings.rates.length > 0
      ? unpricedHours(settings.hours, settings.rates)
      : [];

  return (
    <SetupSection
      id="booking-rules"
      title="Booking rules, hours and prices"
      description="Bookings are whole hours inside opening hours. Each hour costs the rate that covers it."
      aside={
        canWrite && (
          <Button type="button" variant="outline" size="sm" onClick={onEdit}>
            <Pencil />
            Edit
          </Button>
        )
      }
    >
      <OnlineBookingStatus
        status={settings.onlineBooking}
        canOpenPayments={canOpenPayments}
      />
      {gaps.length > 0 && (
        <div
          className="mb-5 flex items-start gap-2.5 px-3.5 py-3"
          style={{
            borderRadius: 10,
            border: "1px solid var(--color-line)",
            background: "var(--color-surface-sunken)",
          }}
        >
          <TriangleAlert
            className="size-4.5 shrink-0 mt-0.5"
            style={{ color: "var(--color-warning)" }}
          />
          <div style={{ fontSize: 13.5, color: "var(--color-text-dark)" }}>
            <div className="font-semibold">
              Some open hours have no price, so nobody can book them
            </div>
            <div style={{ color: "var(--color-text-secondary)" }}>
              {gaps.join(" · ")}. Add a price that covers them (hours past
              midnight use the next day&apos;s prices).
            </div>
          </div>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div>
          <Heading>Rules</Heading>
          <DescriptionList
            items={[
              {
                label: "Pay links due",
                value: `${formatMinutes(settings.deskHoldMinutes)} before the start`,
              },
              {
                label: "Online payment hold",
                value: formatMinutes(settings.onlineHoldMinutes),
              },
              {
                label: "Players cancel or move until",
                value: `${settings.cancelCutoffHours} h before the start`,
              },
              {
                label: "Check in from",
                value: `${formatMinutes(settings.checkInEarlyMinutes)} before the start`,
              },
            ]}
          />
        </div>

        <div>
          <Heading>Opening hours</Heading>
          {settings.hours.length === 0 ? (
            <Muted>No opening hours yet, so nothing can be booked.</Muted>
          ) : (
            <ul className="m-0 p-0 list-none space-y-1">
              {WEEK_ORDER.map((day) => {
                const h = byDay.get(day);
                return (
                  <li
                    key={day}
                    className="flex justify-between gap-3"
                    style={{ fontSize: 13.5 }}
                  >
                    <span style={{ color: "var(--color-text-secondary)" }}>
                      {WEEKDAY_NAMES[day]}
                    </span>
                    <span
                      style={{
                        color: h
                          ? "var(--color-text-dark)"
                          : "var(--color-text-muted)",
                      }}
                    >
                      {h
                        ? `${formatHour(h.opensAt)} – ${formatHour(h.closesAt)}`
                        : "Closed"}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div>
          <Heading>Prices per hour</Heading>
          {settings.rates.length === 0 ? (
            <Muted>No rates yet, so nothing can be booked online.</Muted>
          ) : (
            <ul className="m-0 p-0 list-none space-y-2.5">
              {settings.rates.map((r) => (
                <li key={r.rateId} style={{ fontSize: 13.5 }}>
                  <div className="flex justify-between gap-3">
                    <span
                      style={{
                        color: "var(--color-text-dark)",
                        fontWeight: 500,
                      }}
                    >
                      {decodeHTML(r.name)}
                    </span>
                    <span style={{ color: "var(--color-text-dark)" }}>
                      {formatPeso(r.pricePerHour)}
                    </span>
                  </div>
                  <div
                    style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}
                  >
                    {formatDays(r.daysOfWeek)} · {formatHour(r.startTime)} –{" "}
                    {formatHour(r.endTime)} ·{" "}
                    {r.courtName ? decodeHTML(r.courtName) : "All courts"}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </SetupSection>
  );
};

export default BookingRulesSection;
