import { z } from "zod";
import {
  atMostTwoDecimals,
  emptyToUndefined,
  optionalEmail,
  optionalPhone,
  optionalString,
  queryEnum,
  queryInt,
} from "./_helpers.js";

/**
 * PLAN-008 phase B: the back office — companies onboarded and managed by DGSports.
 * Sign-in, refresh and password change reuse the staff schemas (auth.validator.js).
 */

// Lowercase letters, numbers and single dashes, not at either end (checked without a
// nested-quantifier regex)
const isSlug = (value) =>
  /^[a-z0-9-]+$/.test(value) && !value.startsWith("-") && !value.endsWith("-") && !value.includes("--");

const companySlug = () =>
  emptyToUndefined(
    z
      .string()
      .trim()
      .toLowerCase()
      .max(60, "Keep the link at most 60 characters")
      .refine(isSlug, "Use lowercase letters, numbers and single dashes, e.g. bigpickle-inc")
      .optional()
  );

const companyName = () => z.string().trim().min(1, "Name the company").max(100);

// GET /companies
export const listCompaniesQuerySchema = z.object({
  search: emptyToUndefined(z.string().trim().max(100).optional()),
  status: queryEnum(["Active", "Suspended"]),
  page: queryInt(1),
  pageSize: queryInt(20, { max: 100 }),
});

// :companyId
export const companyIdParamsSchema = z.object({
  companyId: z.string().trim().min(1).max(50),
});

// PLAN-015: DGSports' share of the online payments it collects for the company, 0–100
const commissionPercent = () =>
  z
    .number({ error: "Enter a percentage" })
    .min(0, "At least 0%")
    .max(100, "At most 100%")
    .refine(atMostTwoDecimals, "Use at most 2 decimals")
    .optional();

// POST /companies — the company and its Owner (who gets a temporary password)
export const createCompanySchema = z.object({
  name: companyName(),
  slug: companySlug(),
  contactEmail: optionalEmail(100),
  contactPhone: optionalPhone(),
  commissionPercent: commissionPercent(),
  owner: z.object({
    firstName: z.string().trim().min(1, "Owner's first name is required").max(50),
    lastName: z.string().trim().min(1, "Owner's last name is required").max(50),
    email: z.string().trim().toLowerCase().min(1, "Owner's email is required").email("Invalid email address").max(100),
  }),
});

// PATCH /companies/:companyId — the edit form's details (status has its own routes).
// The contact fields are sent as the form holds them: ""/null/omitted clears one; a
// missing slug keeps the current one.
// PLAN-015: `commissionPercent` (DGSports' share, 0–100) — omitted keeps the current one
export const updateCompanySchema = z.object({
  name: companyName(),
  slug: companySlug(),
  contactEmail: optionalEmail(100),
  contactPhone: optionalPhone(),
  commissionPercent: commissionPercent(),
});

// ── Phase E: super admins and the back office's activity ────────────────────

const personName = (label) => z.string().trim().min(1, `${label} is required`).max(50);

// :platformAdminId
export const platformAdminIdParamsSchema = z.object({
  platformAdminId: z.string().trim().min(1).max(50),
});

// GET /admins
export const listAdminsQuerySchema = z.object({
  status: queryEnum(["Active", "Inactive"]),
});

// POST /admins — a new super admin (gets a temporary password, shown once)
export const createAdminSchema = z.object({
  firstName: personName("First name"),
  lastName: personName("Last name"),
  email: z.string().trim().toLowerCase().min(1, "Email is required").email("Invalid email address").max(100),
});

// PATCH /admins/:platformAdminId — names only
export const updateAdminSchema = z.object({
  firstName: personName("First name"),
  lastName: personName("Last name"),
});

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const queryDate = () => emptyToUndefined(z.string().trim().regex(YMD, "Use a YYYY-MM-DD date").optional());

/** GET /activity — `actions` is utils/platformAudit.js PLATFORM_ACTIONS. */
export const activityQuerySchema = (actions) =>
  z.object({
    companyId: emptyToUndefined(z.string().trim().max(50).optional()),
    platformAdminId: emptyToUndefined(z.string().trim().max(50).optional()),
    action: queryEnum(actions),
    dateFrom: queryDate(),
    dateTo: queryDate(),
    page: queryInt(1),
    pageSize: queryInt(20, { max: 100 }),
  });

// CR-056: the second sign-in step — the challenge from /login and a 6-digit
// authenticator code or a recovery code (ABCDE-FGHIJ)
export const totpSignInSchema = z.object({
  challenge: z.string().min(20).max(2048),
  code: z
    .string()
    .trim()
    .min(6, "Enter the 6-digit code")
    .max(20, "Enter the 6-digit code or a recovery code")
    .regex(/^[A-Za-z0-9 -]+$/, "Enter the 6-digit code or a recovery code"),
});

// POST /auth/me/recovery-codes — new recovery codes need a code from the authenticator
export const totpCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code from your authenticator app"),
});

// CR-065: PUT /settings/watermark — any of the fields; the logo has its own upload
export const watermarkSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    corner: z.enum(["BR", "BL", "TR", "TL"]).optional(),
    widthPercent: z.number().int().min(6, "At least 6%").max(20, "At most 20%").optional(),
    opacity: z.number().int().min(30, "At least 30%").max(100, "At most 100%").optional(),
  })
  .strict();

// ── PLAN-015 phase B: payouts to companies ─────────────────────────────────

const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthField = () => z.string().trim().regex(YM, "Use a YYYY-MM month");

// GET /payouts — `month` YYYY-MM (none: every month), company and status filters
export const payoutListQuerySchema = z.object({
  month: emptyToUndefined(monthField().optional()),
  companyId: emptyToUndefined(z.string().trim().max(50).optional()),
  status: queryEnum(["Unpaid", "PartlyPaid", "Paid", "NothingDue"]),
  page: queryInt(1),
  pageSize: queryInt(20, { max: 100 }),
});

// :payoutStatementId (and :payoutPaymentId)
export const payoutStatementParamsSchema = z.object({
  payoutStatementId: z.string().trim().min(1).max(50),
});
export const payoutPaymentParamsSchema = payoutStatementParamsSchema.extend({
  payoutPaymentId: z.string().trim().min(1).max(50),
});

// POST /payouts/:id/payments — Paid: a transfer, which may be less than the balance
export const recordPayoutSchema = z.object({
  amount: z
    .number({ error: "Enter the amount paid" })
    .positive("Enter more than ₱0")
    .max(9999999999.99)
    .refine(atMostTwoDecimals, "Use at most 2 decimals"),
  paidOn: z.string().trim().regex(YMD, "Use a YYYY-MM-DD date"),
  method: z.string().trim().min(1, "Say how it was paid").max(40),
  reference: optionalString(100),
  note: optionalString(255),
});

// DELETE /payouts/:id/payments/:paymentId — why it's removed
export const removePayoutSchema = z.object({
  reason: z.string().trim().min(1, "Say why it's removed").max(255),
});

// POST /payouts/make — last month's statements now (or an ended month's)
export const makePayoutsSchema = z.object({
  month: emptyToUndefined(monthField().optional()),
});
