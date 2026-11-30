import { Link } from "react-router";
import { ChevronRight, Megaphone } from "lucide-react";

import SectionLabel from "../../../../components/SectionLabel";
import PaddleRack from "../../../../components/PaddleRack";

const card = { background: "var(--color-surface)", border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)", textDecoration: "none" };

/**
 * PLAN-009: on the Play tab — the Open Play sessions the player hosts on their
 * own bookings, and, when a booking of 3 hours or more could host one, the way in.
 */
const HostingSessions = ({ hosting, canHost }) =>
  (hosting.length > 0 || canHost) && (
    <section>
      <SectionLabel>You&apos;re hosting</SectionLabel>
      <ul className="m-0 p-0 list-none grid grid-cols-1 gap-3 lg:grid-cols-2">
        {hosting.map((s) => (
          <li key={s.key}>
            <Link to={s.to} className="press p-4 flex items-center gap-3" style={card}>
              <span className="inline-flex items-center justify-center h-10 w-10 shrink-0" style={{ background: "var(--color-brand-court)", borderRadius: 12 }}>
                <Megaphone className="h-5 w-5" style={{ color: "var(--color-brand-ball)" }} />
              </span>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="block truncate" style={{ fontSize: 14.5, fontWeight: 600, color: "var(--color-text-dark)" }}>
                  {s.title}
                </span>
                <span className="block truncate" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                  {s.live ? "On now · " : ""}
                  {s.when} — {s.where}
                </span>
                <span className="flex items-center gap-2 flex-wrap" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
                  <PaddleRack taken={s.taken} capacity={s.capacity} size="sm" />
                  {s.taken} of {s.capacity} confirmed
                  {s.requests > 0 && (
                    <span
                      className="inline-flex items-center px-2 h-5 rounded-full"
                      style={{ background: "var(--color-brand-ball)", color: "var(--color-brand-ink)", fontSize: 11.5, fontWeight: 700 }}
                    >
                      {s.requests} asking to join
                    </span>
                  )}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0" style={{ color: "var(--color-text-muted)" }} />
            </Link>
          </li>
        ))}
        {canHost && (
          <li>
            <Link to="/open-play/host" className="press p-4 flex items-center gap-3" style={{ ...card, borderStyle: "dashed" }}>
              <span className="inline-flex items-center justify-center h-10 w-10 shrink-0" style={{ background: "var(--color-surface-sunken)", borderRadius: 12 }}>
                <Megaphone className="h-5 w-5" style={{ color: "var(--color-text-secondary)" }} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block" style={{ fontSize: 14.5, fontWeight: 600, color: "var(--color-text-dark)" }}>
                  Host Open Play on your booking
                </span>
                <span className="block" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                  You booked 3 hours or more — let other players join you.
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0" style={{ color: "var(--color-text-muted)" }} />
            </Link>
          </li>
        )}
      </ul>
    </section>
  );

export default HostingSessions;
