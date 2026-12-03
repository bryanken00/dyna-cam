import { z } from "zod";
import { atMostTwoDecimals, emptyToUndefined, optionalString } from "./_helpers.js";

/**
 * PLAN-008 phase C: a company connects its own online-payment account (Admin →
 * Online payment). PLAN-012: Xendit or TLPE (AltPayNet), plus TLPE's Billeroo
 * posting. Every key is a secret: stored encrypted and never returned.
 */

const xenditFields = z.object({
  provider: z.literal("xendit"),
  secretKey: z
    .string()
    .trim()
    .min(20, "Paste the whole secret key")
    .max(200)
    .refine(
      (v) => v.startsWith("xnd_development_") || v.startsWith("xnd_production_"),
      "A Xendit secret key starts with xnd_development_ or xnd_production_"
    ),
  callbackToken: z.string().trim().min(10, "Paste the whole webhook verification token").max(200),
});

const required = (label, max) => z.string().trim().min(1, `Enter the ${label}`).max(max);

const tlpeFields = z.object({
  provider: z.literal("tlpe"),
  authorization: z.string().trim().min(10, "Paste the whole Authorization token").max(4000),
  secret: z.string().trim().min(8, "Paste the whole Secret key").max(1000),
  mode: z.enum(["test", "live"], { message: "Choose Test or Live" }),
  // Sent as each checkout's billing address (players don't type one)
  billing: z.object({
    line1: required("street address", 100),
    line2: optionalString(100),
    city: required("city or municipality", 60),
    province: required("province or region", 60),
    zip: z.string().trim().regex(/^\d{4}$/, "A Philippine ZIP code is 4 digits"),
    country: emptyToUndefined(z.string().trim().length(2).toUpperCase().optional()),
  }),
  // Billeroo: the token is write-only — left out (or "") keeps the saved one
  billerooToken: optionalString(4000),
  billerooSku: optionalString(100),
  billerooServiceFee: emptyToUndefined(
    z.coerce
      .number({ message: "Enter an amount" })
      .min(0, "Can't be negative")
      .max(100000)
      .refine(atMostTwoDecimals, "At most 2 decimals")
      .optional()
  ),
});

// PUT /admin/company-payments — no `provider` (an older page) means Xendit
export const saveCompanyPaymentsSchema = z.preprocess(
  (body) => (body && typeof body === "object" && !body.provider ? { ...body, provider: "xendit" } : body),
  z.discriminatedUnion("provider", [xenditFields, tlpeFields])
);
