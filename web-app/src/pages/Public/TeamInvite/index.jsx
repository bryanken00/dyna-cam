import { Navigate } from "react-router";
import { CircleAlert, Loader2, Trophy, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";

import { useTeamInviteHooks } from "./hooks";
import PublicLayout from "../../../components/layout/PublicLayout";
import GoogleSignInButton from "../../../components/player/GoogleSignInButton";
import ResultState from "../../../components/ResultState";
import Spinner from "../../../components/Spinner";
import CourtBand, { BandFact } from "../../../components/CourtBand";

const card = { background: "var(--color-surface)", border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)" };

/** `/team-invite/:inviteToken` (PLAN-009 phase E) — join your captain's team. */
const TeamInvitePage = () => {
  const { signedIn, profileRedirect, returnPath, invite, isLoading, gone, loadError, handleJoin, isJoining, joinError } = useTeamInviteHooks();

  if (profileRedirect) return <Navigate to={profileRedirect} replace />;
  if (isLoading) {
    return (
      <PublicLayout wide>
        <Spinner className="py-24" tip="Loading the invite…" />
      </PublicLayout>
    );
  }
  if (gone || loadError || !invite) {
    return (
      <PublicLayout wide>
        <div style={card}>
          <ResultState
            status={gone ? "404" : "error"}
            title={gone ? "This invite isn't valid any more" : "Couldn't load the invite"}
            description={gone ? "The team may be full already, or registration has closed. Ask your captain." : "Check your connection and try again."}
          />
        </div>
      </PublicLayout>
    );
  }
  return (
    <PublicLayout wide>
      <div className="space-y-4">
        {/* Wide like Discover: the invite on the court band */}
        <CourtBand
          title={`Team ${invite.teamName}`}
          lead={`${invite.captain ? `${invite.captain} invited you` : "You're invited"} to play ${invite.tournament}.`}
        >
          <BandFact>{invite.division}</BandFact>
          <BandFact>{invite.when}</BandFact>
        </CourtBand>

        <div className="p-5 flex flex-col gap-4 sm:flex-row sm:items-center" style={card}>
          <span className="inline-flex items-center justify-center h-11 w-11 shrink-0" style={{ background: "var(--color-surface-sunken)", borderRadius: 12 }}>
            <Trophy className="h-5 w-5" style={{ color: "var(--color-link)" }} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block" style={{ fontSize: 15, fontWeight: 600, color: "var(--color-text-dark)" }}>
              {invite.division} · {invite.tournament}
            </span>
            <span className="block" style={{ fontSize: 13.5, color: "var(--color-text-secondary)" }}>
              {invite.when} · {invite.venue}
            </span>
          </span>
          {signedIn ? (
            <Button size="lg" className="w-full sm:w-auto h-12 sm:min-w-52" onClick={handleJoin} disabled={isJoining}>
              {isJoining ? <Loader2 className="animate-spin" /> : <UserPlus />}
              Join the team
            </Button>
          ) : (
            <GoogleSignInButton returnPath={returnPath} className="w-full sm:w-auto" />
          )}
        </div>
        {joinError && (
          <p role="alert" className="m-0 flex items-start gap-2" style={{ fontSize: 13.5, color: "var(--color-error)" }}>
            <CircleAlert className="size-4 shrink-0 mt-0.5" />
            {joinError}
          </p>
        )}
      </div>
    </PublicLayout>
  );
};

export default TeamInvitePage;
