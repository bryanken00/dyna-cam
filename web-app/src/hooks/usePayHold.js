import { useCallback, useState } from "react";
import { usePayBookingOnline } from "../services/requests/public/bookings";
import { apiErrorMessage } from "../utils/apiError";
import { useLeavingPage } from "./useLeavingPage";

/**
 * CR-057: pay a booking that's waiting for payment from Play or the Book page's banner —
 * the whole order (its one checkout). Busy until the checkout has opened (BUG-048).
 * `beforeLeave` runs just before going (Book: leaving on purpose skips its "unsaved
 * picks" warning).
 */
export const usePayHold = ({ beforeLeave } = {}) => {
  const payMutation = usePayBookingOnline();
  const { leaving, leaveTo } = useLeavingPage();
  const [payError, setPayError] = useState("");

  const payHold = useCallback(
    (manageToken) => {
      if (!manageToken) return;
      setPayError("");
      payMutation.mutate(manageToken, {
        onSuccess: (response) => {
          const checkoutUrl = response?.data?.checkoutUrl;
          if (!checkoutUrl) return; // paid meanwhile: the queries above refresh
          beforeLeave?.();
          leaveTo(checkoutUrl);
        },
        onError: (err) =>
          setPayError(
            apiErrorMessage(err) ||
              (err?.response
                ? "Couldn't open the payment — please try again."
                : "Couldn't reach DGSports — check your connection."),
          ),
      });
    },
    [payMutation, leaveTo, beforeLeave],
  );

  return { payHold, isPayingHold: payMutation.isPending || leaving, payError };
};
