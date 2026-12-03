import { useQuery } from "@tanstack/react-query";

import { getBarangaysApi } from "../../api/admin/address";
import { placeName } from "../../../utils/psgc";

// CR-059: the barangays come from the API one city at a time, instead of a 6.6 MB file in the
// app. Key: ["psgc", "barangays", cityMunCode]. The list never changes, so it's kept for good.

const toOptions = (apiData) =>
  (apiData?.data?.barangays || [])
    .map((b) => ({ value: b.code, label: placeName(b.name) }))
    .sort((a, b) => a.label.localeCompare(b.label));

/** A city's barangays as dropdown options → [{ value, label }], sorted by name. */
export const useGetBarangays = (cityMunCode, { enabled = true } = {}) =>
  useQuery({
    queryKey: ["psgc", "barangays", cityMunCode],
    queryFn: () => getBarangaysApi(cityMunCode),
    select: toOptions,
    staleTime: Infinity,
    enabled: enabled && !!cityMunCode,
  });
