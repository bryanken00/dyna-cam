import { z } from "zod";

/** CR-059: GET /admin/address/barangays?city= — a PSGC city / municipality code. */
export const barangaysQuerySchema = z.object({
  city: z.string().trim().regex(/^\d{4,9}$/, "Pick a city or municipality"),
});
