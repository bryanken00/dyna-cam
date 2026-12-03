import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  checkInBookingApi,
  getAvailabilityApi,
  getBookingPageApi,
  getMyBookingApi,
  payBookingOnlineApi,
  cancelMyBookingApi,
  getMoveOptionsApi,
  moveMyBookingApi,
  getPublicVenuesApi,
} from "../../api/public/bookings";

// A 404 means the link isn't valid (turned off, replaced) — don't retry it
const retryUnless404 = (count, error) => error?.response?.status !== 404 && count < 2;

// BUG-027: a booking changed from its own page — My games and the bookings a
// player can host on show it too
const invalidateMyGames = (queryClient) => {
  queryClient.invalidateQueries({ queryKey: ["player", "games"] });
  queryClient.invalidateQueries({ queryKey: ["player", "hostable"] });
  queryClient.invalidateQueries({ queryKey: ["player", "openHold"] }); // CR-057
};

// Query: the venue's booking page
export const useGetBookingPage = (bookingToken) => {
  return useQuery({
    queryKey: ["publicBookingPage", bookingToken],
    queryFn: () => getBookingPageApi(bookingToken),
    enabled: !!bookingToken,
    staleTime: 5 * 60 * 1000,
    retry: retryUnless404,
  });
};

// Query: free hours for a date and length — refreshed now and then while open
export const useGetAvailability = ({ bookingToken, date, durationMinutes }) => {
  return useQuery({
    queryKey: ["publicAvailability", bookingToken, date, durationMinutes],
    queryFn: () => getAvailabilityApi({ bookingToken, date, durationMinutes }),
    enabled: !!bookingToken && !!date && !!durationMinutes,
    staleTime: 20 * 1000,
    refetchInterval: 60 * 1000,
    placeholderData: keepPreviousData,
    retry: retryUnless404,
  });
};

// Booking a slot: useCreatePlayerBooking (./player.js) — PLAN-006, signed in only

// Query: one booking by its own link. While it's waiting for payment, check
// again now and then so the page flips to Confirmed once the desk takes it —
// every few seconds while an online checkout is open (Phase F: the player is
// back from Xendit and the payment is on its way).
export const useGetMyBooking = (manageToken) => {
  return useQuery({
    queryKey: ["publicBooking", manageToken],
    queryFn: () => getMyBookingApi(manageToken),
    enabled: !!manageToken,
    staleTime: 15 * 1000,
    retry: retryUnless404,
    refetchInterval: (query) => {
      const booking = query.state.data?.data?.booking;
      if (booking?.status === "Pending") return booking.checkoutOpen ? 5 * 1000 : 30 * 1000;
      // BUG-020: a Confirmed booking still to play — check in opens, it ends, the
      // cut-off passes while the page is open; look again each minute so the page
      // (I'm at the court, Cancel / Move) follows without a reload
      if (booking?.status === "Confirmed" && !booking.hasEnded) return 60 * 1000;
      return false;
    },
    // A phone coming back to this tab gets the booking as it is now
    refetchOnWindowFocus: true,
  });
};

// Mutation: Phase F — open (or reopen) the booking's online checkout. The page
// sends the player to checkoutUrl and shows errors itself.
export const usePayBookingOnline = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: payBookingOnlineApi,
    onSuccess: (_data, { manageToken }) => {
      queryClient.invalidateQueries({ queryKey: ["publicBooking", manageToken] });
      invalidateMyGames(queryClient);
    },
  });
};

// Mutation: Phase D — check the booking in. The page shows errors itself.
export const useCheckInBooking = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: checkInBookingApi,
    onSuccess: (_data, manageToken) => {
      queryClient.invalidateQueries({ queryKey: ["publicBooking", manageToken] });
      invalidateMyGames(queryClient);
    },
  });
};

// Mutation: Phase H — the player cancels. The page shows errors itself.
export const useCancelMyBooking = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: cancelMyBookingApi,
    onSuccess: (_data, manageToken) => {
      queryClient.invalidateQueries({ queryKey: ["publicBooking", manageToken] });
      invalidateMyGames(queryClient);
    },
  });
};

// Query: Phase H — the times a booking can move to on a date (only while the move picker is open)
export const useGetMoveOptions = ({ manageToken, date }, options = {}) => {
  return useQuery({
    queryKey: ["publicMoveOptions", manageToken, date],
    queryFn: () => getMoveOptionsApi({ manageToken, date }),
    enabled: !!manageToken && !!date && options.enabled !== false,
    staleTime: 20 * 1000,
    placeholderData: keepPreviousData,
    retry: false,
  });
};

// Mutation: Phase H — the player moves their booking (once). The page shows errors itself.
export const useMoveMyBooking = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: moveMyBookingApi,
    onSuccess: (_data, { manageToken }) => {
      queryClient.invalidateQueries({ queryKey: ["publicBooking", manageToken] });
      queryClient.invalidateQueries({ queryKey: ["publicMoveOptions", manageToken] });
      invalidateMyGames(queryClient);
    },
  });
};

// Query: CR-030 — the venues taking online bookings (the public "Book a court" list)
export const useGetPublicVenues = () => {
  return useQuery({
    queryKey: ["publicVenues"],
    queryFn: getPublicVenuesApi,
    staleTime: 5 * 60 * 1000,
  });
};

// Query: BUG-027 — is Google sign-in on for this server? The venue list says
// (`signInAvailable`; the same cached call /book makes). true until it's known,
// so a slow or failed answer never hides the sign-in button.
export const useSignInAvailable = () => {
  const { data } = useQuery({
    queryKey: ["publicVenues"],
    queryFn: getPublicVenuesApi,
    staleTime: 5 * 60 * 1000,
    select: (response) => response?.data?.signInAvailable !== false,
  });
  return data !== false;
};

