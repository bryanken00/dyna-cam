import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import dayjs from "dayjs";

import { useLeavingPage } from "../../../hooks/useLeavingPage";
import { confirm } from "../../../store/confirmStore";
import { usePayCountdown } from "../../../hooks/usePayCountdown";
import { copyText } from "../../../utils/clipboard";
import { formatPeso, hourMinutes } from "../../../utils/dynaCam";
import { apiErrorMessage } from "../../../utils/apiError";
import { decodeHTML } from "../../../utils/decode-html";
import { gamePageUrl } from "../../../utils/mainApp";
import {
  useCancelMyBooking,
  useCheckInBooking,
  useGetMoveOptions,
  useGetMyBooking,
  useMoveMyBooking,
  usePayBookingOnline,
} from "../../../services/requests/public/bookings";
import { usePageTitle } from "../../../hooks/usePageTitle";

/** A failed check-in or Pay → the sentence under the button. */
const actionErrorMessage = (error) => {
  const apiMessage = apiErrorMessage(error);
  if (!error?.response) return "Couldn't reach DGSports — check your connection and try again.";
  return apiMessage || "Something went wrong. Please try again.";
};

/**
 * `/booking/:manageToken` (PLAN-003): the player's own booking — its code,
 * where and when, what's owed and by when; during its time, Check in starts
 * the recorded game (Phase D). Phase F: Pay now opens Xendit's checkout; back
 * from it (?checkout=done) the page polls until the payment lands — only the
 * webhook (or the API asking Xendit) confirms it, never the redirect. Phase H:
 * Cancel (full refund of an online payment) and Move (once, to a time at the
 * same price or less) until the venue's cut-off — the API's `actions` says
 * which are on.
 */
export const useBookingPageHooks = () => {
  const { manageToken } = useParams();
  const { data, isLoading, error, refetch, isFetching } = useGetMyBooking(manageToken);
  const booking = data?.data?.booking || null;
  // CR-064: seconds left to pay; at 0 the booking is read again (the API has released it)
  const payLeft = usePayCountdown(booking?.status === "Pending" ? booking?.payBy : null, refetch);
  usePageTitle("Booking", booking?.venue?.name ? decodeHTML(booking.venue.name) : "");

  const checkInMutation = useCheckInBooking();
  const { leaving, leaveTo } = useLeavingPage(); // BUG-048: check-in opens the game page
  const [checkInError, setCheckInError] = useState("");

  // BUG-021: back from the checkout — "done" (paid, or so it seems) or "failed" (cancelled
  // or declined). Read once, then dropped from the address so a copied link is clean.
  const [searchParams, setSearchParams] = useSearchParams();
  const [checkoutReturn] = useState(() => searchParams.get("checkout"));
  useEffect(() => {
    if (!searchParams.has("checkout")) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("checkout");
        return next;
      },
      { replace: true },
    );
  }, [searchParams, setSearchParams]);
  // "Checking your payment…" only for a minute: a payment that hasn't landed by then
  // didn't go through, and the page says so (with Pay again and the deadline)
  const [checkWindowOver, setCheckWindowOver] = useState(false);
  useEffect(() => {
    if (checkoutReturn !== "done") return undefined;
    const timer = setTimeout(() => setCheckWindowOver(true), 60 * 1000);
    return () => clearTimeout(timer);
  }, [checkoutReturn]);
  const payMutation = usePayBookingOnline();
  const [payError, setPayError] = useState("");
  // PLAN-012: the method picked before paying (a TLPE venue); none for Xendit
  const [paymentMethod, setPaymentMethod] = useState("");
  const paymentMethods = booking?.paymentMethods || [];
  const needsPaymentMethod = paymentMethods.length > 0 && !paymentMethod;
  const [isRedirecting, setIsRedirecting] = useState(false);
  // Back from the checkout through the browser's back button (the page restored from
  // its cache): the Pay button mustn't stay spinning
  useEffect(() => {
    const onShow = (event) => {
      if (event.persisted) setIsRedirecting(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const handlePay = useCallback(() => {
    setPayError("");
    payMutation.mutate({ manageToken, paymentMethod }, {
      onSuccess: (response) => {
        const checkoutUrl = response?.data?.checkoutUrl;
        if (response?.data?.paid || !checkoutUrl) {
          toast.success(response?.message || "Payment received");
          refetch();
          return;
        }
        setIsRedirecting(true);
        window.location.assign(checkoutUrl);
      },
      onError: (err) => {
        setPayError(actionErrorMessage(err));
        refetch();
      },
    });
  }, [payMutation, manageToken, paymentMethod, refetch]);

  // ─── Phase H: cancel ───────────────────────────────────────────────
  const cancelMutation = useCancelMyBooking();
  const [changeError, setChangeError] = useState("");

  const handleCancel = useCallback(async () => {
    if (!booking) return;
    setChangeError("");
    const paidOnline = booking.paymentStatus === "Paid" && booking.payMethod === "Online";
    const ok = await confirm({
      title: "Cancel this booking?",
      description: paidOnline
        ? `The court is released and your ${formatPeso(booking.price)} is refunded in full to the account you paid with.`
        : booking.checkoutOpen
          ? "The court is released for others to book. If a payment still comes through, it's refunded in full."
          : "The court is released for others to book. This can't be undone.",
      confirmText: "Cancel booking",
      cancelText: "Keep it",
      danger: true,
    });
    if (!ok) return;
    cancelMutation.mutate(manageToken, {
      onSuccess: (response) => toast.success(response?.message || "Booking cancelled"),
      onError: (err) => {
        setChangeError(actionErrorMessage(err));
        refetch();
      },
    });
  }, [booking, cancelMutation, manageToken, refetch]);

  // ─── Phase H: move ─────────────────────────────────────────────────
  const [moveOpen, setMoveOpen] = useState(false);
  const [pickedMoveDate, setPickedMoveDate] = useState(null);
  const [moveSlot, setMoveSlot] = useState(null); // { courtKey, startTime }
  const moveMutation = useMoveMyBooking();

  // Start on the booking's own day
  const bookingDay = booking ? dayjs(booking.startAt).format("YYYY-MM-DD") : null;
  const moveDate = pickedMoveDate || bookingDay;
  const {
    data: moveData,
    isLoading: moveLoading,
    error: moveError,
  } = useGetMoveOptions({ manageToken, date: moveDate }, { enabled: moveOpen });
  const moveOptions = moveData?.data || null;


  // The picked new time: court and times (the booking keeps its own price)
  const movePicked = useMemo(() => {
    if (!moveSlot || !moveOptions) return null;
    const court = moveOptions.courts.find((c) => c.key === moveSlot.courtKey);
    const slotInfo = court?.slots.find((x) => x.startTime === moveSlot.startTime);
    if (!court || !slotInfo?.available) return null;
    // CR-049: "24:00", "25:00", … are past midnight
    const start = dayjs(moveDate).add(hourMinutes(moveSlot.startTime), "minute");
    return { courtName: decodeHTML(court.name), start, end: start.add(moveOptions.durationMinutes, "minute") };
  }, [moveSlot, moveOptions, moveDate]);

  const handleOpenMove = useCallback(() => {
    setChangeError("");
    setMoveSlot(null);
    setPickedMoveDate(null);
    setMoveOpen(true);
  }, []);
  const handleCloseMove = useCallback(() => setMoveOpen(false), []);
  const handlePickMoveDate = useCallback((value) => {
    setPickedMoveDate(value);
    setMoveSlot(null);
  }, []);
  const handlePickMoveSlot = useCallback((courtKey, startTime) => {
    setMoveSlot({ courtKey, startTime });
    setChangeError("");
  }, []);

  const handleMove = useCallback(() => {
    if (!moveSlot) return;
    setChangeError("");
    moveMutation.mutate(
      { manageToken, body: { courtKey: moveSlot.courtKey, date: moveDate, startTime: moveSlot.startTime } },
      {
        onSuccess: () => {
          toast.success("Moved — we've emailed you the new time");
          setMoveOpen(false);
          setMoveSlot(null);
        },
        onError: (err) => {
          setChangeError(actionErrorMessage(err));
          setMoveSlot(null);
          refetch();
        },
      },
    );
  }, [moveSlot, moveMutation, manageToken, moveDate, refetch]);

  const handleCopyLink = useCallback(async () => {
    const ok = await copyText(window.location.href);
    if (ok) toast.success("Link copied — keep it to come back to your booking");
    else toast.error("Couldn't copy the link");
  }, []);

  const handleCheckIn = useCallback(() => {
    setCheckInError("");
    checkInMutation.mutate(manageToken, {
      onSuccess: (response) => {
        const shareToken = response?.data?.shareToken;
        // PLAN-009: the game's page stays on the main app
        if (shareToken) leaveTo(gamePageUrl(shareToken));
      },
      onError: (err) => {
        setCheckInError(actionErrorMessage(err));
        refetch();
      },
    });
  }, [checkInMutation, manageToken, refetch, leaveTo]);

  return {
    booking,
    venueName: decodeHTML(booking?.venue?.name),
    courtName: decodeHTML(booking?.courtName),
    isLoading,
    isFetching,
    // A 404 / 400 means the link no longer works (the booking was removed) — say so even
    // with an old copy on screen (BUG-023, round 2)
    notFound: error?.response?.status === 404 || error?.response?.status === 400,
    // BUG-023: a failed refresh keeps the booking on screen — the error page is only for
    // a booking that never loaded
    loadError: !booking && error && ![400, 404].includes(error.response?.status) ? error : null,
    reconnecting: Boolean(booking && error) && ![400, 404].includes(error?.response?.status),
    refetch,
    handleCopyLink,
    handleCheckIn,
    isCheckingIn: checkInMutation.isPending || leaving,
    checkInError,
    payLeft,
    // Waiting for an online payment to land (back from the checkout)
    awaitingPayment:
      checkoutReturn === "done" && !checkWindowOver && booking?.status === "Pending" && !!booking?.checkoutOpen,
    // BUG-021: back from a checkout Xendit reports cancelled or declined. (After the
    // minute of "Checking…", a payment that hasn't shown is just "Pay now" again — it can
    // still land, and the page keeps polling while a checkout is open.)
    // BUG-054: or the API learned the last checkout failed (TLPE comes back the same way
    // either way) — with the provider's reason when it gave one
    paymentFailed:
      booking?.status === "Pending" &&
      booking?.paymentStatus === "Unpaid" &&
      (checkoutReturn === "failed" || Boolean(booking?.paymentFailure)),
    failureReason: booking?.paymentFailure?.reason || null,
    // BUG-019: Pay charges the whole order this booking was booked with
    payAmount: booking?.order?.total ?? booking?.price ?? 0,
    orderBookings: booking?.order?.bookings || [],
    handlePay,
    paymentMethods,
    paymentMethod,
    setPaymentMethod,
    needsPaymentMethod,
    isPaying: payMutation.isPending || isRedirecting,
    payError,
    // Phase H
    handleCancel,
    isCancelling: cancelMutation.isPending,
    changeError,
    moveOpen,
    handleOpenMove,
    handleCloseMove,
    moveOptions,
    moveLoading,
    moveError,
    moveDate,
    moveSlot,
    movePicked,
    handlePickMoveDate,
    handlePickMoveSlot,
    handleMove,
    isMoving: moveMutation.isPending,
  };
};
