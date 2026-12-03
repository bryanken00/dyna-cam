import { toast } from "sonner";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  getVenuesApi,
  getVenueByIdApi,
  createVenueApi,
  updateVenueApi,
  deleteVenueApi,
} from "../../api/admin/venues";

// BUG-024: courts and venues feed the Bookings and Payments pickers (the day grid's
// New booking, closures, rates) — refresh them too, or a new court can't be picked
const invalidatePickers = (queryClient) => {
  queryClient.invalidateQueries({ queryKey: ["bookings", "options"] });
  // BUG-047: a court added, stopped or removed changes the Bookings day grid's columns
  queryClient.invalidateQueries({ queryKey: ["bookings", "day"] });
  queryClient.invalidateQueries({ queryKey: ["bookingSettings"] });
  queryClient.invalidateQueries({ queryKey: ["payments", "options"] });
  // BUG-035: Open Play, Tournaments and Clubs pick venues and courts too
  queryClient.invalidateQueries({ queryKey: ["openPlay", "options"] });
  queryClient.invalidateQueries({ queryKey: ["tournaments", "options"] });
  queryClient.invalidateQueries({ queryKey: ["clubs", "options"] });
};


// Query: Get all venues
export const useGetVenues = (filters = {}, options = {}) => {
  return useQuery({
    queryKey: ["venues", filters],
    queryFn: () => getVenuesApi(filters),
    staleTime: 5 * 60 * 1000, // 5 minutes
    placeholderData: keepPreviousData,
    ...options,
  });
};

// Query: Get single venue
export const useGetVenueById = (venueId, options = {}) => {
  return useQuery({
    queryKey: ["venues", venueId],
    queryFn: () => getVenueByIdApi(venueId),
    staleTime: 10 * 60 * 1000, // 10 minutes
    ...options,
    enabled: !!venueId && (options.enabled ?? true),
  });
};

// Mutation: Create venue
export const useCreateVenue = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createVenueApi,
    onSuccess: () => {
      toast.success("Venue created successfully");
      queryClient.invalidateQueries({ queryKey: ["venues"] });
      // The Courts / Clips venue pickers
      queryClient.invalidateQueries({ queryKey: ["courts", "options"] });
      queryClient.invalidateQueries({ queryKey: ["clips", "options"] });
      invalidatePickers(queryClient);
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || "Failed to create venue");
    },
  });
};

// Mutation: Update venue
export const useUpdateVenue = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ venueId, venueData }) => updateVenueApi(venueId, venueData),
    onSuccess: () => {
      toast.success("Venue updated successfully");
      queryClient.invalidateQueries({ queryKey: ["venues"] });
      // Courts and clips show the venue's name
      queryClient.invalidateQueries({ queryKey: ["courts"] });
      queryClient.invalidateQueries({ queryKey: ["clips"] });
      invalidatePickers(queryClient);
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || "Failed to update venue");
    },
  });
};

// Mutation: Delete venue — also retires its courts and revokes its boxes
export const useDeleteVenue = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteVenueApi,
    onSuccess: () => {
      toast.success("Venue deleted successfully");
      queryClient.invalidateQueries({ queryKey: ["venues"] });
      queryClient.invalidateQueries({ queryKey: ["courts"] });
      queryClient.invalidateQueries({ queryKey: ["clips", "options"] });
      invalidatePickers(queryClient);
    },
    onError: (error) => {
      toast.error(error.response?.data?.message || "Failed to delete venue");
    },
  });
};
