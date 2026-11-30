import { Link, Navigate } from "react-router";
import { CalendarPlus, Check, CircleAlert, Loader2, MapPin, Megaphone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { useHostOpenPlayHooks } from "./hooks";
import CourtBand from "../../../components/CourtBand";
import PublicLayout from "../../../components/layout/PublicLayout";
import ListSkeleton from "../../../components/ListSkeleton";
import LevelSelect from "../../../components/LevelSelect";
import GoogleSignInButton from "../../../components/player/GoogleSignInButton";
import ResultState from "../../../components/ResultState";
import SectionLabel from "../../../components/SectionLabel";

const card = { background: "var(--color-surface)", border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)" };
const label = { fontSize: 13.5, fontWeight: 600, color: "var(--color-text-dark)" };
const hint = { fontSize: 12.5, color: "var(--color-text-muted)" };

/**
 * `/open-play/host` (PLAN-009) — host Open Play on your own court booking:
 * pick the booking (3 hours or more), say who it's for and what it costs.
 * The fee is paid to you at the court; the app only shows it.
 */
const HostOpenPlayPage = () => {
  const {
    signedIn,
    profileRedirect,
    minHours,
    bookings,
    picked,
    group,
    handlePick,
    form,
    handleField,
    maxPlayers,
    handleSubmit,
    isSaving,
    formError,
    isLoading,
  } = useHostOpenPlayHooks();

  if (profileRedirect) return <Navigate to={profileRedirect} replace />;

  return (
    <PublicLayout wide>
      <div className="space-y-5">
        <CourtBand
          title="Host Open Play"
          lead={`Open your court to other players. Host on a booking of ${minHours} hours or more — players join here, and pay you at the court.`}
        />
        {!signedIn ? (
          <div style={card}>
            <ResultState
              status="404"
              icon={<Megaphone className="w-6 h-6" strokeWidth={1.8} />}
              title="Sign in to host"
              description="Use the Google account you booked with."
              action={<GoogleSignInButton returnPath="/open-play/host" />}
            />
          </div>
        ) : isLoading ? (
          <ListSkeleton rows={2} />
        ) : bookings.length === 0 ? (
          <div style={card}>
            <ResultState
              status="404"
              icon={<CalendarPlus className="w-6 h-6" strokeWidth={1.8} />}
              title={`Book ${minHours} hours or more first`}
              description={`You host Open Play on your own court booking — a paid booking of at least ${minHours} hours in a row.`}
              action={
                <Button asChild>
                  <Link to="/book">Book a court</Link>
                </Button>
              }
            />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start" noValidate>
            {/* Wide like Discover: your bookings on the left, the session on the right */}
            <section className="min-w-0">
              <SectionLabel>Your booking</SectionLabel>
              <ul className="m-0 p-0 list-none space-y-2" role="group" aria-label="Your bookings">
                {bookings.map((b) => {
                  const on = picked.includes(b.key);
                  const dim = group && b.group !== group;
                  return (
                    <li key={b.key}>
                      <button
                        type="button"
                        onClick={() => handlePick(b)}
                        aria-pressed={on}
                        className="press w-full text-left p-4 flex items-center gap-3.5"
                        style={{
                          ...card,
                          borderColor: on ? "var(--color-brand-court)" : "var(--color-line)",
                          background: on ? "var(--color-brand-blue-soft)" : "var(--color-surface)",
                          opacity: dim ? 0.6 : 1,
                        }}
                      >
                        <span
                          className="inline-flex items-center justify-center size-6 shrink-0 rounded-md"
                          style={{
                            border: `1.5px solid ${on ? "var(--color-brand-court)" : "var(--color-line)"}`,
                            background: on ? "var(--color-brand-court)" : "transparent",
                            color: "var(--color-brand-on-court)",
                          }}
                        >
                          {on && <Check className="size-4" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block" style={{ fontFamily: "var(--font-display)", fontSize: 16, fontWeight: 600, color: "var(--color-text-dark)" }}>
                            {b.courtName}, {b.day}
                          </span>
                          <span className="flex items-center gap-1.5" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">
                              {b.venueName} — {b.time} ({b.hours} hours)
                            </span>
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="m-0 mt-2" style={hint}>
                Booked several courts for the same hours? Pick them all for one bigger session.
              </p>
            </section>

            <div className="space-y-6 min-w-0 lg:sticky lg:top-22">
              <section className="space-y-4">
                <SectionLabel>The session</SectionLabel>
                <label className="block space-y-1.5">
                  <span style={label}>Name</span>
                  <Input className="h-11" maxLength={100} value={form.title} onChange={(e) => handleField("title", e.target.value)} placeholder="e.g., Saturday morning dinks" />
                </label>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block space-y-1.5">
                    <span style={label}>Lowest level</span>
                    <LevelSelect value={form.minLevel} onChange={(v) => handleField("minLevel", v)} label="Lowest level" />
                  </label>
                  <label className="block space-y-1.5">
                    <span style={label}>Highest level</span>
                    <LevelSelect value={form.maxLevel} onChange={(v) => handleField("maxLevel", v)} label="Highest level" />
                  </label>
                  <label className="block space-y-1.5">
                    <span style={label}>Most players</span>
                    <Input className="h-11" inputMode="numeric" value={form.capacity} onChange={(e) => handleField("capacity", e.target.value.replace(/\D/g, ""))} />
                    <span className="block" style={hint}>
                      Up to {maxPlayers} — about 4 to 8 a court.
                    </span>
                  </label>
                  <label className="block space-y-1.5">
                    <span style={label}>Fee per player (₱, optional)</span>
                    <Input className="h-11" inputMode="decimal" value={form.fee} onChange={(e) => handleField("fee", e.target.value)} placeholder="Free" />
                    <span className="block" style={hint}>
                      Players pay you at the court — the app doesn&apos;t collect it.
                    </span>
                  </label>
                </div>
                <label className="block space-y-1.5">
                  <span style={label}>Notes for players (optional)</span>
                  <Textarea rows={2} maxLength={500} value={form.description} onChange={(e) => handleField("description", e.target.value)} placeholder="e.g., Bring your own paddle. Games to 11." />
                </label>
              </section>

              {formError && (
                <p role="alert" className="m-0 flex items-start gap-2" style={{ fontSize: 13.5, color: "var(--color-error)" }}>
                  <CircleAlert className="size-4 shrink-0 mt-0.5" />
                  {formError}
                </p>
              )}
              <Button type="submit" size="lg" className="w-full h-12 text-base" disabled={isSaving}>
                {isSaving ? <Loader2 className="animate-spin" /> : <Megaphone />}
                Host this session
              </Button>
            </div>
          </form>
        )}
      </div>
    </PublicLayout>
  );
};

export default HostOpenPlayPage;
