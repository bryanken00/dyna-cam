import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { usePayBookingOnline } from "../services/requests/public/bookings";
import { apiErrorMessage } from "../utils/apiError";
import { useLeavingPage } from "./useLeavingPage";

/**
 * CR-057: pay a booking that's waiting for payment from Play or the Book page's banner —
 * the whole order (its one checkout). Busy until the checkout has opened (BUG-048).
 * `beforeLeave` runs just before going (Book: leaving on purpose skips its "unsaved
 * picks" warning).
 *
 * PLAN-012: a TLPE venue needs a payment method. Its open checkout reopens without one; if
 * that has run out, the API answers PAYMENT_METHOD and the player goes to the booking's own
 * page, which has the method picker.
 */
export const usePayHold = ({ beforeLeave } = {}) => {
  const payMutation = usePayBookingOnline();
  const navigate = useNavigate();
  const { leaving, leaveTo } = useLeavingPage();
  const [payError, setPayError] = useState("");

  const payHold = useCallback(
    (manageToken) => {
      if (!manageToken) return;
      setPayError("");
      payMutation.mutate({ manageToken }, {
        onSuccess: (response) => {
          const checkoutUrl = response?.data?.checkoutUrl;
          if (!checkoutUrl) return; // paid meanwhile: the queries above refresh
          beforeLeave?.();
          leaveTo(checkoutUrl);
        },
        onError: (err) => {
          if (err?.response?.data?.code === "PAYMENT_METHOD") {
            beforeLeave?.();
            navigate(`/booking/${manageToken}`);
            return;
          }
          setPayError(
            apiErrorMessage(err) ||
              (err?.response
                ? "Couldn't open the payment — please try again."
                : "Couldn't reach DGSports — check your connection."),
          );
        },
      });
    },
    [payMutation, leaveTo, beforeLeave, navigate],
  );

  return { payHold, isPayingHold: payMutation.isPending || leaving, payError };
};
