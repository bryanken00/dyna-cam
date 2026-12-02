import { Link, Navigate } from "react-router";
import {
  CalendarDays,
  CircleAlert,
  CreditCard,
  Hourglass,
  LayoutGrid,
  Loader2,
  MapPin,
  Navigation,
  RotateCcw,
  Share2,
  Signal,
  GraduationCap,
  Users,
  UsersRound,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import { useOpenPlaySessionHooks } from "./hooks";
import PublicLayout from "../../../components/layout/PublicLayout";
import GoogleSignInButton from "../../../components/player/GoogleSignInButton";
import ResultState from "../../../components/ResultState";
import SectionLabel from "../../../components/SectionLabel";
import CourtBand, { BandFact } from "../../../components/CourtBand";
import PaddleRack from "../../../components/PaddleRack";
import HostPanel from "./components/HostPanel";
import MyQueue from "./components/MyQueue";
import Spinner from "../../../components/Spinner";
import PaymentMethodPicker from "../../../components/PaymentMethodPicker";

const cardStyle = {
  background: "var(--color-surface)",
  border: "1px solid var(--color-line)",
  borderRadius: "var(--radius-card)",
};
const rowStyle = { fontSize: 14, color: "var(--color-text-secondary)" };
const rowIcon = "h-4 w-4 shrink-0 mt-0.5";

/** "You're in" / "Pay to keep your spot" — the player's spot, with its actions. */
const MySpot = ({ mine, cancelBy, payHostLine, hostName, onPay, onCancel, isPaying, isCancelling, picker = null, needsMethod = false }) => {
  // PLAN-009: asked to join a player-hosted session — waiting for the host
  if (mine.status === "Requested") {
    return (
      <div className="p-4 space-y-3" style={{ ...cardStyle, borderColor: "var(--color-warning)" }}>
        <div className="flex items-start gap-3">
          <Hourglass className="size-5 shrink-0 mt-0.5" style={{ color: "var(--color-warning)" }} />
          <div>
            <div style={{ fontSize: 15.5, fontWeight: 600, color: "var(--color-text-dark)" }}>Waiting for {hostName} to confirm</div>
            <div style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
              You asked to join. You&apos;ll get an email and a notification when {hostName} answers.
            </div>
          </div>
        </div>
        <Button size="lg" variant="outline" className="h-12" onClick={onCancel} disabled={isCancelling}>
          {isCancelling ? <Loader2 className="animate-spin" /> : null}
          Withdraw request
        </Button>
      </div>
    );
  }
  const pending = mine.status === "Pending";
  return (
    <div className="p-4 space-y-3" style={{ ...cardStyle, borderColor: pending ? "var(--color-warning)" : "var(--color-success)" }}>
      <div>
        <div style={{ fontSize: 15.5, fontWeight: 600, color: "var(--color-text-dark)" }}>
          {pending ? "Pay to keep your spot" : mine.status === "CheckedIn" ? "You're checked in" : "You're in"}
        </div>
        <div style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
          {pending
            ? "Your spot is held for a few minutes while you pay."
            : mine.paymentStatus === "Paid"
              ? cancelBy
                ? `Paid. Can't make it? Cancel by ${cancelBy} for a refund.`
                : "Paid."
              : payHostLine
                ? `${payHostLine} Can't make it? Give your spot up so someone else can play.`
                : "Free. Can't make it? Give your spot up so someone else can play."}
        </div>
      </div>
      {pending && picker}
      <div className="flex gap-2 flex-wrap">
        {pending && (
          <Button size="lg" className="h-12 flex-1" onClick={onPay} disabled={isPaying || needsMethod}>
            {isPaying ? <Loader2 className="animate-spin" /> : <CreditCard />}
            Pay now
          </Button>
        )}
        {mine.status !== "CheckedIn" && (
          <Button size="lg" variant="outline" className="h-12" onClick={onCancel} disabled={isCancelling}>
            {isCancelling ? <Loader2 className="animate-spin" /> : null}
            {pending ? "Cancel" : "Give up my spot"}
          </Button>
        )}
      </div>
    </div>
  );
};

/**
 * `/open-play/:playToken` (PLAN-009 phase C) — an Open Play session's page:
 * details, who's going (first names and levels), and join / pay / cancel.
 */
const OpenPlaySessionPage = () => {
  const {
    signedIn,
    profileRedirect,
    returnPath,
    session,
    open,
    mine,
    queue,
    cancelBy,
    isLoading,
    isFetching,
    notFound,
    loadError,
    refetch,
    actionError,
    handleJoin,
    handlePay,
    paymentMethods,
    paymentMethod,
    setPaymentMethod,
    needsPaymentMethod,
    handleCancel,
    handleShare,
    isHost,
    hostPlayers,
    hostRequests,
    handleAnswer,
    answeringCode,
    editing,
    editError,
    handleEditStart,
    handleEditCancel,
    handleEditField,
    handleEditSave,
    isSavingEdit,
    handleRemovePlayer,
    removingCode,
    handleCancelHosted,
    isCancellingHosted,
    isJoining,
    isPaying,
    isCancelling,
  } = useOpenPlaySessionHooks();

  if (profileRedirect) return <Navigate to={profileRedirect} replace />;
  // PLAN-009: hosted by a player — they collect the fee at the court
  const hostName = session?.host || "the host";
  const payHostLine = session?.payToHost && session.paid ? `Pay ${session.fee} to ${hostName} at the court.` : "";
  // PLAN-012: a TLPE venue's methods, picked before joining or paying (none for Xendit)
  const methodPicker = (
    <PaymentMethodPicker
      className=""
      methods={paymentMethods}
      value={paymentMethod}
      onChange={setPaymentMethod}
      disabled={isJoining || isPaying}
    />
  );
  if (isLoading) {
    return (
      <PublicLayout wide>
        <Spinner className="py-24" tip="Loading the session…" />
      </PublicLayout>
    );
  }
  if (notFound || loadError || !session) {
    return (
      <PublicLayout wide>
        <div style={cardStyle}>
          <ResultState
            status={notFound ? "404" : "error"}
            title={notFound ? "This session isn't available" : "Couldn't load the session"}
            description={notFound ? "It may have been removed. Find another in Open Play." : "Check your connection and try again."}
            action={
              !notFound && (
                <Button onClick={() => refetch()} disabled={isFetching}>
                  <RotateCcw />
                  Try again
                </Button>
              )
            }
          />
        </div>
      </PublicLayout>
    );
  }

  return (
    <PublicLayout wide>
      <div className="space-y-4">
        {/* PLAN-009 design pass: the session on the court band */}
        <CourtBand title={session.title} lead={`${session.clinic ? "Clinic" : "Open Play"} at ${session.venue}${session.host ? `, hosted by ${session.host}` : ""}`}>
          {session.state === "Live" && <BandFact>On now</BandFact>}
          {session.state === "Cancelled" && <BandFact>Cancelled</BandFact>}
          {session.state === "Ended" && <BandFact>Over</BandFact>}
          <BandFact>{session.paid ? `${session.fee} per player` : "Free"}</BandFact>
          {session.state !== "Cancelled" && session.state !== "Ended" && <BandFact>{session.spots}</BandFact>}
        </CourtBand>

        {/* Wide like Discover: the session on the left, joining (or your spot, or the host's panel) on the right */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-6 lg:items-start">
          <div className="space-y-4 min-w-0 lg:col-start-1 lg:row-start-1">
            <div className="p-4 space-y-2.5" style={cardStyle}>
              <div className="flex items-start gap-2.5" style={rowStyle}>
                <CalendarDays className={rowIcon} />
                <span>
                  {session.day}
                  <br />
                  {session.time}
                </span>
              </div>
              <div className="flex items-start gap-2.5" style={rowStyle}>
                <MapPin className={rowIcon} />
                <span>
                  {session.venue}
                  {session.address && (
                    <>
                      <br />
                      <span style={{ color: "var(--color-text-muted)" }}>{session.address}</span>
                    </>
                  )}
                </span>
              </div>
              <div className="flex items-start gap-2.5" style={rowStyle}>
                <LayoutGrid className={rowIcon} />
                <span>{session.courts}</span>
              </div>
              <div className="flex items-start gap-2.5" style={rowStyle}>
                <Signal className={rowIcon} />
                <span>{session.level}</span>
              </div>
              {session.coach && (
                <div className="flex items-start gap-2.5" style={rowStyle}>
                  <GraduationCap className={rowIcon} />
                  <span>Coach {session.coach}</span>
                </div>
              )}
              {session.club && (
                <div className="flex items-start gap-2.5" style={rowStyle}>
                  <UsersRound className={rowIcon} />
                  <span>
                    For members of{" "}
                    <Link to={`/clubs/${session.club.key}`} style={{ color: "var(--color-link)", fontWeight: 600 }}>
                      {session.club.name}
                    </Link>{" "}
                    only
                  </span>
                </div>
              )}
              <div className="flex items-start gap-2.5" style={rowStyle}>
                <Users className={rowIcon} />
                <span className="flex items-center gap-3 flex-wrap">
                  <PaddleRack taken={session.taken} capacity={session.capacity} />
                  <span>
                    {session.spotsLine}, <strong style={{ color: session.full ? "var(--color-error)" : "inherit" }}>{session.spots.toLowerCase()}</strong>
                  </span>
                </span>
              </div>
              <div className="flex items-start gap-2.5" style={rowStyle}>
                <CreditCard className={rowIcon} />
                <span>
                  {!session.paid ? "Free" : session.payToHost ? `${session.fee} per player, paid to ${hostName} at the court` : `${session.fee} per player, paid online`}
                </span>
              </div>
              {session.description && (
                <p className="m-0 pt-1" style={{ fontSize: 13.5, color: "var(--color-text-secondary)" }}>
                  {session.description}
                </p>
              )}
              <div className="flex gap-2 pt-1 flex-wrap">
                {session.directionsUrl && (
                  <Button asChild size="sm" variant="outline">
                    <a href={session.directionsUrl} target="_blank" rel="noopener noreferrer">
                      <Navigation />
                      Directions
                    </a>
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={handleShare}>
                  <Share2 />
                  Share
                </Button>
              </div>
            </div>

          </div>

          <div className="space-y-4 min-w-0 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-22">
            {/* PLAN-009 phase D: my place in line while it runs */}
            <MyQueue queue={queue} />

            {isHost ? (
              <HostPanel
                open={open}
                fee={session.paid ? session.fee : ""}
                players={hostPlayers}
                requests={hostRequests}
                onAnswer={handleAnswer}
                answeringCode={answeringCode}
                editing={editing}
                editError={editError}
                onEditStart={handleEditStart}
                onEditCancel={handleEditCancel}
                onEditField={handleEditField}
                onEditSave={handleEditSave}
                isSavingEdit={isSavingEdit}
                onRemove={handleRemovePlayer}
                removingCode={removingCode}
                onCancelSession={handleCancelHosted}
                isCancellingSession={isCancellingHosted}
              />
            ) : mine ? (
              <MySpot
                mine={mine}
                cancelBy={cancelBy}
                payHostLine={payHostLine}
                hostName={hostName}
                onPay={handlePay}
                onCancel={handleCancel}
                isPaying={isPaying}
                isCancelling={isCancelling}
                picker={methodPicker}
                needsMethod={needsPaymentMethod}
              />
            ) : !open ? (
              <div className="p-4" style={cardStyle}>
                <p className="m-0" style={{ fontSize: 14, color: "var(--color-text-secondary)" }}>
                  {session.state === "Cancelled"
                    ? session.host
                      ? "This session was cancelled."
                      : "The venue cancelled this session."
                    : "This session is over."}
                </p>
              </div>
            ) : !signedIn ? (
              <div className="p-5" style={cardStyle}>
                <ResultState
                  status="404"
                  icon={<Users className="w-6 h-6" strokeWidth={1.8} />}
                  title="Sign in to join"
                  description="Use your Google account — your spot and the venue's emails go to it."
                  action={<GoogleSignInButton returnPath={returnPath} />}
                />
              </div>
            ) : (
              <div className="space-y-2">
                {session.levelWarning && (
                  <p className="m-0 flex items-start gap-2" style={{ fontSize: 13, color: "var(--color-warning)" }}>
                    <CircleAlert className="size-4 shrink-0 mt-0.5" />
                    {session.levelWarning}
                  </p>
                )}
                {!session.full && methodPicker}
                <Button
                  size="lg"
                  className="w-full h-14 text-base font-semibold"
                  onClick={handleJoin}
                  disabled={
                    isJoining ||
                    session.full ||
                    (session.paid && !session.payOnline) ||
                    (!session.full && needsPaymentMethod)
                  }
                >
                  {isJoining ? <Loader2 className="animate-spin" /> : <Users className="size-5" />}
                  {session.full
                    ? "This session is full"
                    : session.payToHost
                      ? `Ask ${hostName} to join${session.paid ? ` · ${session.fee} at the court` : ""}`
                      : !session.paid
                        ? "Join — it's free"
                        : `Join · ${session.fee}`}
                </Button>
              </div>
            )}

            {actionError && (
              <p role="alert" className="m-0 flex items-start gap-2" style={{ fontSize: 13.5, color: "var(--color-error)" }}>
                <CircleAlert className="size-4 shrink-0 mt-0.5" />
                {actionError}
              </p>
            )}
          </div>

          <section className="min-w-0 lg:col-start-1 lg:row-start-2">
            <SectionLabel>Who's going ({session.players.length})</SectionLabel>
            {session.players.length === 0 ? (
              <p className="m-0" style={{ fontSize: 13.5, color: "var(--color-text-muted)" }}>
                Nobody yet — be the first.
              </p>
            ) : (
              <ul className="m-0 p-0 list-none flex flex-wrap gap-2">
                {session.players.map((p, i) => (
                  <li
                    key={`${p.firstName}-${i}`}
                    className="inline-flex items-center gap-2 pl-1 pr-3 py-1"
                    style={{ fontSize: 13, border: "1px solid var(--color-line)", borderRadius: 999, color: "var(--color-text-dark)", background: "var(--color-surface)" }}
                  >
                    <span
                      className="inline-flex items-center justify-center size-7 rounded-full"
                      style={{ background: "var(--color-brand-blue-soft)", color: "var(--color-brand-blue)", fontWeight: 700, fontSize: 12 }}
                    >
                      {p.firstName.charAt(0).toUpperCase()}
                    </span>
                    <span>
                      {p.firstName}
                      {p.level && <span className="block" style={{ fontSize: 11.5, color: "var(--color-text-muted)", lineHeight: 1.2 }}>{p.level}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </PublicLayout>
  );
};

export default OpenPlaySessionPage;
