import { Navigate } from "react-router";
import dayjs from "dayjs";
import {
  CalendarCheck,
  CalendarClock,
  ChevronDown,
  CircleAlert,
  CreditCard,
  Loader2,
  LogIn,
  Navigation,
  Phone,
  RotateCcw,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";

import { useBookPageHooks } from "./hooks";
import PublicLayout from "../../../components/layout/PublicLayout";
import ResultState from "../../../components/ResultState";
import SectionLabel from "../../../components/SectionLabel";
import Spinner from "../../../components/Spinner";
import BookingDatePicker from "../../../components/BookingDatePicker";
import CourtSlotPicker from "../../../components/CourtSlotPicker";
import PaymentMethodPicker from "../../../components/PaymentMethodPicker";
import GoogleSignInButton from "../../../components/player/GoogleSignInButton";
import PayHoldButton from "../../../components/player/PayHoldButton";
import { getImageUrl } from "../../../utils/upload";
import { decodeHTML } from "../../../utils/decode-html";
import { formatPeso } from "../../../utils/dynaCam";
import {
  PHONE_MAX_LENGTH,
  PHONE_PLACEHOLDER,
  formatPhoneDisplay,
  formatPhoneOnChange,
} from "../../../utils/phoneFormat";

const FOOTER = "Your game is recorded only once you check in at the court.";

/** CR-049: "11:00 PM", or "Fri 1:00 AM" for a time past midnight of the page's date. */
const runClock = (time, date) =>
  time.format("YYYY-MM-DD") === date ? time.format("h:mm A") : time.format("ddd h:mm A");

const cardStyle = {
  background: "var(--color-surface)",
  border: "1px solid var(--color-line)",
  borderRadius: "var(--radius-card)",
};

const iconPrefix = "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2";
const mutedIcon = { color: "var(--color-text-muted)" };

/**
 * `/book/:bookingToken` (PLAN-003 Phase C) — a venue's online booking page:
 * date → courts and hours → who's playing → Book, which sends the player to
 * Xendit's checkout (GCash, Maya, card…; CR-046: online only). CR-057: a phone
 * keeps the total and Review in a bar above the tabs, and an unpaid booking at
 * any venue shows up top with its Pay button. CR-032:
 * on wide screens the picker is the left column and the details card the
 * right one, kept in view; phones keep the single column. PLAN-006: booking
 * needs a Google sign-in — anyone can browse the times; Book asks a signed-out
 * player to sign in first (and brings them back to the same slot).
 */
const BookPage = () => {
  const {
    page,
    signedIn,
    profileRedirect,
    player,
    playerLoading,
    signInAvailable,
    signInReturnPath,
    handleLeaveToSignIn,
    venueName,
    isLoading,
    isFetching,
    notFound,
    loadError,
    refetch,
    openDays,
    date,
    availability,
    availabilityLoading,
    availabilityUpdating,
    availabilityError,
    isPicked,
    picked,
    handlePickDate,
    handleTogglePick,
    handleClearPicks,
    form,
    handleBook,
    payOnline,
    paymentSandbox,
    paymentMethods,
    paymentMethod,
    setPaymentMethod,
    needsPaymentMethod,
    isBooking,
    bookError,
    hold,
    handlePayHold,
    isPayingHold,
    holdPayError,
    refetchHold,
    summaryRef,
    summaryTotalRef,
    showReviewBar,
    handleReview,
  } = useBookPageHooks();

  if (profileRedirect) return <Navigate to={profileRedirect} replace />;

  if (isLoading) {
    return (
      <PublicLayout wide>
        <Spinner className="py-24" tip="Loading…" />
      </PublicLayout>
    );
  }

  if (notFound) {
    return (
      <PublicLayout wide>
        <ResultState
          status="404"
          title="This booking link isn't valid"
          description="It may be out of date, or the venue isn't taking online bookings right now. Ask the venue for its current link."
        />
      </PublicLayout>
    );
  }

  if (loadError || !page) {
    return (
      <PublicLayout wide>
        <ResultState
          status="error"
          title="Couldn't load the booking page"
          description="Check your connection and try again."
          action={
            <Button onClick={() => refetch()} disabled={isFetching}>
              <RotateCcw />
              Try again
            </Button>
          }
        />
      </PublicLayout>
    );
  }

  const logo = getImageUrl(page.venue.logoUrl);

  return (
    <PublicLayout footer={FOOTER} wide signIn={signInAvailable}>
      <div className="space-y-4">
        {/* Venue */}
        <div className="p-6 flex flex-col items-center gap-2 text-center" style={cardStyle}>
          {logo && <img src={logo} alt="" className="object-contain" style={{ maxHeight: 64, maxWidth: 200 }} />}
          <h1
            className="m-0 font-semibold leading-tight"
            style={{ fontSize: 28, letterSpacing: "-0.5px", color: "var(--color-text-dark)" }}
          >
            Book a court
          </h1>
          <p className="m-0" style={{ fontSize: 14, fontWeight: 500, color: "var(--color-text-secondary)" }}>
            {venueName}
          </p>
          {page.venue.address && (
            <p className="m-0" style={{ fontSize: 13, color: "var(--color-text-muted)" }}>
              {decodeHTML(page.venue.address)}
            </p>
          )}
          {/* CR-050: Google Maps directions to the venue's pin */}
          {page.venue.directionsUrl && (
            <a
              href={page.venue.directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 hover:underline"
              style={{ fontSize: 13, fontWeight: 600, color: "var(--color-link)" }}
            >
              <Navigation className="h-3.5 w-3.5" />
              Get directions
            </a>
          )}
        </div>

        {/* CR-057: one unpaid booking at a time (BUG-042) — at any venue, so say so up top */}
        {hold ? (
          <div
            role="status"
            className="p-4 space-y-3"
            style={{ ...cardStyle, borderColor: "var(--color-warning)" }}
          >
            <div className="flex items-start gap-2">
              <CreditCard className="size-5 shrink-0 mt-0.5" style={{ color: "var(--color-text-secondary)" }} />
              <div className="min-w-0">
                <p className="m-0" style={{ fontSize: 14.5, fontWeight: 600, color: "var(--color-text-dark)" }}>
                  You have an unpaid booking at {decodeHTML(hold.venueName)}
                </p>
                <p className="m-0" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                  {dayjs(hold.startAt).format("ddd, MMM D · h:mm A")}. Pay for it, or let it go, before booking
                  again.
                </p>
                {/* Its own line: a 44 px target inside the sentence spread the lines apart */}
                <a
                  href={hold.bookingUrl}
                  className="-my-1 inline-flex min-h-11 items-center hover:underline"
                  style={{ fontSize: 13, fontWeight: 600, color: "var(--color-link)" }}
                >
                  See booking
                </a>
              </div>
            </div>
            <PayHoldButton
              pay={hold}
              onPay={handlePayHold}
              isPaying={isPayingHold}
              onExpired={refetchHold}
              className="sm:max-w-sm"
            />
            {holdPayError ? (
              <p role="alert" className="m-0" style={{ fontSize: 13, color: "var(--color-error)" }}>
                {holdPayError}
              </p>
            ) : null}
          </div>
        ) : null}

        {!signInAvailable || !payOnline ? (
          // PLAN-006: booking online needs a Google sign-in, which this server doesn't have
          <div className="p-6" style={cardStyle}>
            <ResultState
              status="404"
              icon={<CalendarClock className="w-6 h-6" strokeWidth={1.8} />}
              title="Online booking isn't available right now"
              description={
                page.venue.phone
                  ? `Please call ${formatPhoneDisplay(page.venue.phone)} or book at the front desk.`
                  : "Please call the venue or book at the front desk."
              }
            />
          </div>
        ) : page.courts.length === 0 ? (
          <div className="p-6" style={cardStyle}>
            <ResultState
              status="error"
              title="No courts to book right now"
              description="Please call the venue to book."
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-6">
            {/* Left: date, then courts and hours (CR-047: tap as many as you like) */}
            <div className="p-4 sm:p-5 space-y-6 min-w-0" style={cardStyle}>
              {/* Date */}
              <div>
                <SectionLabel>Date</SectionLabel>
                <BookingDatePicker date={date} today={page.today} openDays={openDays} onPick={handlePickDate} />
              </div>

              {/* Court + time */}
              <div>
                <SectionLabel>Courts and hours</SectionLabel>
                <p className="m-0 mb-3" style={{ fontSize: 13, color: "var(--color-text-muted)" }}>
                  Tap every hour you want, on any court, up to closing. Hours next to each other on a court
                  are one game; you pay for everything at once.
                </p>
                {/* BUG-048: the last day's hours stay on screen while the new day's load */}
                {availabilityUpdating ? (
                  <p
                    className="m-0 mb-2 flex items-center gap-2"
                    role="status"
                    style={{ fontSize: 13, color: "var(--color-text-secondary)" }}
                  >
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    Updating…
                  </p>
                ) : null}
                <div
                  aria-busy={availabilityUpdating}
                  inert={availabilityUpdating}
                  className={availabilityUpdating ? "opacity-50 transition-opacity" : "transition-opacity"}
                >
                  <CourtSlotPicker
                    availability={availability}
                    loading={availabilityLoading}
                    error={availabilityError}
                    durationMinutes={60}
                    isPicked={isPicked}
                    onPick={handleTogglePick}
                    emptyHint="Nothing free that day — try another date."
                    columnsClassName="grid-cols-3 sm:grid-cols-4 xl:grid-cols-6"
                  />
                </div>
              </div>
            </div>

            {/* Right: details + book. CR-032: stretched to the left card's height,
                its contents kept in view while the left side scrolls */}
            <div className="flex flex-col gap-4 min-w-0">
              {picked ? (
                <div ref={summaryRef} className="p-5 lg:flex-1 scroll-mt-20" style={cardStyle}>
                  <div className="lg:sticky lg:top-22">
                    {/* CR-047: one game per run of neighbouring hours, all paid together */}
                    <div
                      className="mb-5"
                      style={{
                        background: "var(--color-surface-sunken)",
                        border: "1px solid var(--color-line)",
                        borderRadius: 12,
                      }}
                    >
                      <div
                        className="px-3.5 pt-3 flex items-center justify-between"
                        style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}
                      >
                        <span>{dayjs(date).format("ddd, MMM D")}</span>
                        {/* CR-057: a 44 px target, without moving the row */}
                        <button
                          type="button"
                          onClick={handleClearPicks}
                          className="-my-2.5 -mr-3 min-h-11 px-3 hover:underline"
                          style={{ fontWeight: 600, color: "var(--color-link)" }}
                        >
                          Clear
                        </button>
                      </div>
                      <ul className="m-0 p-0 list-none">
                        {picked.runs.map((run) => (
                          <li
                            key={`${run.courtKey}@${run.startTime}`}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div style={{ fontSize: 14, fontWeight: 600, color: "var(--color-text-dark)" }}>
                                {run.courtName}
                              </div>
                              <div style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                                {/* CR-049: an hour past midnight names its day */}
                                {runClock(run.start, date)} – {runClock(run.end, date)}
                              </div>
                            </div>
                            <span style={{ fontSize: 14, fontWeight: 600, color: "var(--color-text-dark)" }}>
                              {formatPeso(run.price)}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <div
                        ref={summaryTotalRef}
                        className="px-3.5 py-3 flex items-center justify-between"
                        style={{ borderTop: "1px solid var(--color-line)" }}
                      >
                        <span style={{ fontSize: 13.5, color: "var(--color-text-secondary)" }}>
                          {picked.runs.length === 1 ? "1 game" : `${picked.runs.length} games`}
                        </span>
                        <span style={{ fontSize: 20, fontWeight: 600, color: "var(--color-text-dark)" }}>
                          {formatPeso(picked.total)}
                        </span>
                      </div>
                    </div>

                    {!signedIn ? (
                      // PLAN-006: signed out — sign in with Google first, then come back to this slot
                      <div className="space-y-4">
                        <div className="flex items-start gap-2.5" style={{ fontSize: 13.5, color: "var(--color-text-dark)" }}>
                          <LogIn className="size-4.5 shrink-0 mt-0.5" style={{ color: "var(--color-text-secondary)" }} />
                          <span>
                            Sign in with Google to book. Your booking and the videos of your games are saved to
                            your account — find them any time in My games.
                          </span>
                        </div>
                        <GoogleSignInButton
                          returnPath={signInReturnPath}
                          onClick={handleLeaveToSignIn}
                          className="w-full h-12"
                        />
                      </div>
                    ) : (
                    <Form {...form}>
                      <form onSubmit={handleBook} noValidate>
                        <SectionLabel>Who&apos;s booking</SectionLabel>
                        <div className="space-y-4">
                          {/* PLAN-006: the name and email are the player's Google account */}
                          <div
                            className="p-3"
                            style={{ border: "1px solid var(--color-line)", borderRadius: 12 }}
                          >
                            {playerLoading || !player ? (
                              <span style={{ fontSize: 13, color: "var(--color-text-muted)" }}>Loading your details…</span>
                            ) : (
                              <>
                                <div style={{ fontSize: 14, fontWeight: 600, color: "var(--color-text-dark)" }}>
                                  {decodeHTML(player.name)}
                                </div>
                                <div style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>{player.email}</div>
                              </>
                            )}
                          </div>
                          <FormField
                            control={form.control}
                            name="phone"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Phone</FormLabel>
                                <div className="relative">
                                  <Phone className={iconPrefix} style={mutedIcon} />
                                  <FormControl>
                                    <Input
                                      placeholder={PHONE_PLACEHOLDER}
                                      className="h-11 pl-9"
                                      inputMode="tel"
                                      autoComplete="tel"
                                      maxLength={PHONE_MAX_LENGTH}
                                      {...field}
                                      onChange={(e) => field.onChange(formatPhoneOnChange(e.target.value))}
                                    />
                                  </FormControl>
                                </div>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>

                        {/* CR-046: pay first to reserve — always online, no pay at the desk */}
                        <div
                          className="mt-5 flex items-start gap-2.5 p-3"
                          style={{
                            background: "var(--color-surface-sunken)",
                            border: "1px solid var(--color-line)",
                            borderRadius: 12,
                            fontSize: 13,
                            color: "var(--color-text-dark)",
                          }}
                        >
                          <CreditCard
                            className="size-4.5 shrink-0 mt-0.5"
                            style={{ color: "var(--color-text-secondary)" }}
                          />
                          <span>
                            {paymentMethods.length > 0
                              ? `Pay ${formatPeso(picked.total)} on TLPE's secure page with the method you pick below.`
                              : paymentSandbox
                                ? `Pay ${formatPeso(picked.total)} on a test checkout — no real money moves.`
                                : `Pay ${formatPeso(picked.total)} with GCash, Maya or a card on Xendit's secure page.`}{" "}
                            The court is yours once it&apos;s paid — we hold it for {page.rules.onlineHoldMinutes} minutes
                            while you pay. Cancel up to {page.rules.cancelCutoffHours} hours before for a full refund.
                          </span>
                        </div>

                        <PaymentMethodPicker
                          methods={paymentMethods}
                          value={paymentMethod}
                          onChange={setPaymentMethod}
                          disabled={isBooking}
                        />

                        <Button
                          type="submit"
                          size="lg"
                          className="w-full mt-5 h-12"
                          disabled={isBooking || playerLoading || !player || needsPaymentMethod}
                        >
                          {isBooking ? <Loader2 className="animate-spin" /> : <CalendarCheck />}
                          {picked.runs.length === 1
                            ? `Book ${picked.runs[0].courtName}, pay ${formatPeso(picked.total)} now`
                            : `Book ${picked.runs.length} games, pay ${formatPeso(picked.total)} now`}
                        </Button>
                      </form>
                    </Form>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  className="hidden lg:flex lg:flex-1 p-6 flex-col items-center justify-center gap-2 text-center"
                  style={{ ...cardStyle, border: "1px dashed var(--color-line)" }}
                >
                  <CalendarClock className="size-6" style={mutedIcon} />
                  <p className="m-0" style={{ fontSize: 14, fontWeight: 600, color: "var(--color-text-dark)" }}>
                    Pick your hours
                  </p>
                  <p className="m-0" style={{ fontSize: 13, color: "var(--color-text-muted)" }}>
                    Choose a date, then tap the hours you want on any courts. What you&apos;re booking and the total show here.
                  </p>
                </div>
              )}

              {/* Outside the details card: a refused slot is cleared, and the card with it */}
              {bookError && (
                <p
                  role="alert"
                  className="m-0 flex items-start gap-2 p-3"
                  style={{
                    fontSize: 13.5,
                    color: "var(--color-error)",
                    border: "1px solid var(--color-line)",
                    borderRadius: 12,
                    background: "var(--color-surface)",
                  }}
                >
                  <CircleAlert className="size-4 shrink-0 mt-0.5" />
                  {bookError}
                </p>
              )}
            </div>
          </div>
        )}

        {page.venue.phone && (
          <p className="m-0 text-center" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
            Questions? Call {formatPhoneDisplay(page.venue.phone)}
          </p>
        )}

        {/* CR-057: on a phone the summary is below every court — keep the total and a way
            to it in view, just above the tab bar */}
        {showReviewBar ? (
          <>
            <div aria-hidden className="h-20 md:hidden" />
            <div
              className="md:hidden fixed inset-x-0 z-30 px-3 pb-2"
              style={{ bottom: "calc(4rem + env(safe-area-inset-bottom))" }}
            >
              <div
                className="mx-auto flex max-w-xl items-center justify-between gap-3 p-2 pl-4 shadow-lg"
                style={{ ...cardStyle, borderRadius: 16 }}
              >
                <div className="min-w-0" aria-live="polite">
                  <div style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                    {picked.runs.length === 1 ? "1 game" : `${picked.runs.length} games`}
                  </div>
                  <div style={{ fontSize: 17, fontWeight: 700, color: "var(--color-text-dark)" }}>
                    {formatPeso(picked.total)}
                  </div>
                </div>
                <Button type="button" onClick={handleReview} className="h-11 px-5">
                  Review
                  <ChevronDown className="size-4" />
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </PublicLayout>
  );
};

export default BookPage;
