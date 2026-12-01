import { Link, Navigate } from "react-router";
import { ChevronRight, CircleAlert, Loader2, UsersRound } from "lucide-react";

import { Button } from "@/components/ui/button";

import { useClubHooks } from "./hooks";
import PublicLayout from "../../../components/layout/PublicLayout";
import GoogleSignInButton from "../../../components/player/GoogleSignInButton";
import ResultState from "../../../components/ResultState";
import SectionLabel from "../../../components/SectionLabel";
import Spinner from "../../../components/Spinner";
import CourtBand, { BandFact } from "../../../components/CourtBand";

const card = { background: "var(--color-surface)", border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)" };

/** `/clubs/:clubKey` (PLAN-009 phase F) — a club's page. */
const ClubPage = () => {
  const { signedIn, profileRedirect, returnPath, club, membership, isLoading, notFound, loadError, handleJoin, handleLeave, isJoining, isLeaving, actionError } = useClubHooks();

  if (profileRedirect) return <Navigate to={profileRedirect} replace />;
  if (isLoading) {
    return (
      <PublicLayout wide>
        <Spinner className="py-24" tip="Loading the club…" />
      </PublicLayout>
    );
  }
  if (notFound || loadError || !club) {
    return (
      <PublicLayout wide>
        <div style={card}>
          <ResultState status={notFound ? "404" : "error"} title={notFound ? "This club isn't available" : "Couldn't load the club"} description={notFound ? "It may have been removed." : "Check your connection and try again."} />
        </div>
      </PublicLayout>
    );
  }
  return (
    <PublicLayout wide>
      <div className="space-y-5">
        {/* Wide like Discover: the club on the court band */}
        <CourtBand title={club.name} lead={club.venue}>
          <BandFact>
            {club.members} member{club.members === 1 ? "" : "s"}
          </BandFact>
          <BandFact>{club.approval ? "The club approves new members" : "Anyone can join"}</BandFact>
        </CourtBand>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-6 lg:items-start">
          {/* Right on large screens (first on phones): about, and join / leave */}
          <div className="p-5 space-y-4 min-w-0 lg:order-2 lg:sticky lg:top-22" style={card}>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center justify-center h-11 w-11 shrink-0" style={{ background: "var(--color-surface-sunken)", borderRadius: 12 }}>
                <UsersRound className="h-5 w-5" style={{ color: "var(--color-link)" }} />
              </span>
              <span className="min-w-0">
                <span className="block truncate" style={{ fontSize: 15, fontWeight: 600, color: "var(--color-text-dark)" }}>
                  {membership === "Active" ? "You're a member" : membership === "Pending" ? "Waiting for approval" : "Join the club"}
                </span>
                <span className="block" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                  Members-only sessions and the club's regulars.
                </span>
              </span>
            </div>
            {club.description && (
              <p className="m-0 whitespace-pre-line" style={{ fontSize: 14, color: "var(--color-text-secondary)" }}>
                {club.description}
              </p>
            )}
            {!signedIn ? (
              <GoogleSignInButton returnPath={returnPath} className="w-full" />
            ) : membership === "Active" ? (
              <Button variant="outline" className="w-full" onClick={handleLeave} disabled={isLeaving}>
                Leave the club
              </Button>
            ) : membership === "Pending" ? (
              <Button variant="outline" className="w-full" onClick={handleLeave} disabled={isLeaving}>
                Cancel request
              </Button>
            ) : (
              <Button size="lg" className="w-full h-12" onClick={handleJoin} disabled={isJoining}>
                {isJoining && <Loader2 className="animate-spin" />}
                {club.approval ? "Ask to join" : "Join the club"}
              </Button>
            )}
            {actionError && (
              <p role="alert" className="m-0 flex items-start gap-2" style={{ fontSize: 13.5, color: "var(--color-error)" }}>
                <CircleAlert className="size-4 shrink-0 mt-0.5" />
                {actionError}
              </p>
            )}
          </div>

          {/* Left: the club's sessions and its members */}
          <div className="space-y-5 min-w-0 lg:order-1">
            <section>
              <SectionLabel>Club sessions</SectionLabel>
              {club.sessions.length === 0 ? (
                <p className="m-0 p-4" style={{ ...card, fontSize: 13.5, color: "var(--color-text-muted)" }}>
                  Nothing coming up.
                </p>
              ) : (
                <ul className="m-0 p-0 list-none grid grid-cols-1 gap-3 xl:grid-cols-2">
                  {club.sessions.map((s) => (
                    <li key={s.key}>
                      <Link to={s.to} className="press h-full p-4 flex items-center gap-3" style={{ ...card, textDecoration: "none" }}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate" style={{ fontSize: 14.5, fontWeight: 600, color: "var(--color-text-dark)" }}>
                            {s.title}
                          </span>
                          <span className="block truncate" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                            {s.when}
                          </span>
                          <span className="block truncate" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
                            {s.line}
                          </span>
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0" style={{ color: "var(--color-text-muted)" }} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <SectionLabel>Members · {club.people.length}</SectionLabel>
              <ul className="m-0 p-0 list-none flex flex-wrap gap-2">
                {club.people.map((p, i) => (
                  <li key={`${p.firstName}-${i}`} className="px-3 py-1.5" style={{ fontSize: 13, border: "1px solid var(--color-line)", borderRadius: 999, background: "var(--color-surface)" }}>
                    {p.firstName}
                    {p.level && <span style={{ color: "var(--color-text-muted)" }}> · {p.level}</span>}
                    {p.admin && <span style={{ color: "var(--color-link)" }}> · admin</span>}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
};

export default ClubPage;
