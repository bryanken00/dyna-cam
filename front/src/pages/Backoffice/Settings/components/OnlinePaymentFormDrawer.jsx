import { useEffect, useRef } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { KeyRound, Loader2, PlugZap, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

import PasswordInput from "../../../../components/PasswordInput";
import SectionLabel from "../../../../components/SectionLabel";
import { useDiscardGuard } from "../../../../hooks/useDiscardGuard";
import { useSavePlatformPayments } from "../../../../services/requests/backoffice/payments";

// Mirrors backoffice-payments.validator.js
const xenditSchema = z.object({
  provider: z.literal("xendit"),
  secretKey: z
    .string()
    .trim()
    .min(20, "Paste the whole secret key")
    .refine(
      (v) => v.startsWith("xnd_development_") || v.startsWith("xnd_production_"),
      "A Xendit secret key starts with xnd_development_ or xnd_production_",
    ),
  callbackToken: z.string().trim().min(10, "Paste the whole webhook verification token"),
});

const required = (label) => z.string().trim().min(1, `Enter the ${label}`);

const tlpeSchema = z.object({
  provider: z.literal("tlpe"),
  authorization: z.string().trim().min(10, "Paste the whole Authorization token"),
  secret: z.string().trim().min(8, "Paste the whole Secret key"),
  mode: z.enum(["test", "live"]),
  billing: z.object({
    line1: required("street address").max(100),
    line2: z.string().trim().max(100),
    city: required("city or municipality").max(60),
    province: required("province or region").max(60),
    zip: z.string().trim().regex(/^\d{4}$/, "A Philippine ZIP code is 4 digits"),
  }),
  billerooToken: z.string().trim().max(4000),
  billerooSku: z.string().trim().max(100),
  billerooServiceFee: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= 100000), "Enter an amount, e.g. 15.00"),
});

const SCHEMAS = { xendit: xenditSchema, tlpe: tlpeSchema };

// The schema follows the provider picked
const resolver = (values, context, options) => zodResolver(SCHEMAS[values.provider])(values, context, options);

const emptyOf = (entity) => ({
  provider: entity?.provider === "tlpe" ? "tlpe" : "xendit",
  secretKey: "",
  callbackToken: "",
  authorization: "",
  secret: "",
  mode: entity?.provider === "tlpe" && entity?.mode === "live" ? "live" : "test",
  billing: {
    line1: entity?.tlpe?.billing?.line1 || "",
    line2: entity?.tlpe?.billing?.line2 || "",
    city: entity?.tlpe?.billing?.city || "",
    province: entity?.tlpe?.billing?.province || "",
    zip: entity?.tlpe?.billing?.zip || "",
  },
  billerooToken: "",
  billerooSku: entity?.billeroo?.sku || "",
  billerooServiceFee: entity?.billeroo?.serviceFee ? String(entity.billeroo.serviceFee) : "",
});

/** Only the chosen provider's fields go to the API. */
const toPayload = (values) => {
  if (values.provider === "xendit") {
    return { provider: "xendit", secretKey: values.secretKey, callbackToken: values.callbackToken };
  }
  return {
    provider: "tlpe",
    authorization: values.authorization,
    secret: values.secret,
    mode: values.mode,
    billing: values.billing,
    billerooToken: values.billerooToken,
    billerooSku: values.billerooSku,
    billerooServiceFee: values.billerooServiceFee,
  };
};

const PROVIDERS = [
  { value: "xendit", label: "Xendit" },
  { value: "tlpe", label: "TLPE (AltPayNet)" },
];

const textField = (form, name, label, { required: isRequired = false, placeholder = "", className = "mb-5" } = {}) => (
  <FormField
    control={form.control}
    name={name}
    render={({ field }) => (
      <FormItem className={className}>
        <FormLabel>
          {label} {isRequired && <span style={{ color: "var(--color-error)" }}>*</span>}
        </FormLabel>
        <FormControl>
          <Input placeholder={placeholder} autoComplete="off" {...field} />
        </FormControl>
        <FormMessage />
      </FormItem>
    )}
  />
);

const secretField = (form, name, label, { required: isRequired = true, placeholder = "", description = null } = {}) => (
  <FormField
    control={form.control}
    name={name}
    render={({ field }) => (
      <FormItem className="mb-5">
        <FormLabel>
          {label} {isRequired && <span style={{ color: "var(--color-error)" }}>*</span>}
        </FormLabel>
        <FormControl>
          <PasswordInput placeholder={placeholder} autoComplete="off" {...field} />
        </FormControl>
        {description && <FormDescription>{description}</FormDescription>}
        <FormMessage />
      </FormItem>
    )}
  />
);

/**
 * CR-066: connect (or replace) DGSports' own online-payment account, which every
 * company's players pay into (moved from Admin, where each company connected its own).
 * PLAN-012: Xendit or TLPE (AltPayNet) — TLPE with its billing address and, optionally,
 * Billeroo posting. Every key is a secret — never shown again after saving.
 */
const OnlinePaymentFormDrawer = ({ open, onClose, onSuccess, entity = null }) => {
  const form = useForm({ resolver, defaultValues: emptyOf(entity) });
  const {
    formState: { isDirty, isSubmitSuccessful },
  } = form;
  const provider = useWatch({ control: form.control, name: "provider" });
  const saveMutation = useSavePlatformPayments();
  const { reset: resetSave } = saveMutation;
  const providerLabel = provider === "tlpe" ? "TLPE" : "Xendit";
  // The provider's refusal (a wrong key, an IP not whitelisted), shown in the drawer
  const serverError = saveMutation.error
    ? saveMutation.error.response?.data?.message || `Couldn't connect ${providerLabel}. Please try again.`
    : "";

  // Reset when the drawer opens — not when the page refetches meanwhile (that would wipe typed keys)
  const entityRef = useRef(entity);
  useEffect(() => {
    entityRef.current = entity;
  }, [entity]);
  useEffect(() => {
    if (!open) return;
    form.reset(emptyOf(entityRef.current));
    resetSave();
  }, [open, form, resetSave]);

  const handleClose = () => {
    form.reset(emptyOf(entityRef.current));
    onClose();
  };

  const { guardedClose, markSaved } = useDiscardGuard({
    open,
    isDirty,
    isSubmitSuccessful,
    noun: "payment keys",
    onClose: handleClose,
    label: "OnlinePaymentFormDrawer",
  });

  const onSubmit = async (values) => {
    try {
      await saveMutation.mutateAsync(toPayload(values));
      markSaved();
      onSuccess?.();
    } catch {
      // shown under the fields (serverError)
    }
  };

  const replacing = entity?.source === "platform" && entity?.provider === provider;
  const switching = entity?.source === "platform" && entity?.provider !== provider;
  const openCheckouts = entity?.openCheckouts || 0;
  const billerooSaved = Boolean(entity?.billeroo?.connected);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) guardedClose();
      }}
    >
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full gap-0 p-0 sm:max-w-140"
        style={{ background: "var(--color-surface)" }}
      >
        <SheetTitle className="sr-only">Connect online payment</SheetTitle>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} autoComplete="off" className="flex h-full flex-col">
            <div className="flex-1 overflow-y-auto p-6">
              <div className="flex items-start justify-between gap-3 mb-7">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="inline-flex items-center justify-center w-11 h-11 rounded-xl shrink-0 bg-(image:--gradient-primary)">
                    <PlugZap className="w-5.5 h-5.5 text-white" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="m-0 font-semibold leading-tight" style={{ fontSize: 19, color: "var(--color-text-dark)" }}>
                      {replacing ? `Replace ${providerLabel} keys` : `Connect ${providerLabel}`}
                    </h2>
                    <p className="m-0 mt-0.5" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                      Every company&apos;s players pay into DGSports&apos; account.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={guardedClose}
                  aria-label="Close"
                  className="inline-flex items-center justify-center shrink-0 transition-colors hover:bg-(--color-surface-sunken)"
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    border: "1px solid var(--color-line)",
                    color: "var(--color-text-secondary)",
                  }}
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>

              <SectionLabel>Payment provider</SectionLabel>
              <div className="grid grid-cols-2 gap-2 mb-6" role="radiogroup" aria-label="Payment provider">
                {PROVIDERS.map((p) => (
                  <Button
                    key={p.value}
                    type="button"
                    role="radio"
                    aria-checked={provider === p.value}
                    variant={provider === p.value ? "default" : "outline"}
                    onClick={() => form.setValue("provider", p.value, { shouldDirty: true })}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>

              {provider === "xendit" ? (
                <>
                  <SectionLabel>From DGSports&apos; Xendit dashboard</SectionLabel>
                  <p className="m-0 mb-4" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                    Settings → API keys: create a <b>secret key</b> with write access to Invoices and Refunds. Settings →
                    Webhooks: copy the <b>verification token</b>. Test keys (xnd_development_…) take test payments only.
                  </p>
                  {secretField(form, "secretKey", "Secret key", {
                    placeholder: "xnd_production_…",
                    description: "Stored encrypted — nobody can read it back, not even you.",
                  })}
                  {secretField(form, "callbackToken", "Webhook verification token", { placeholder: "From Settings → Webhooks" })}
                </>
              ) : (
                <>
                  <SectionLabel>From AltPayNet</SectionLabel>
                  <p className="m-0 mb-4" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                    The <b>Authorization token</b> and <b>Secret key</b> AltPayNet sent for TLPE. AltPayNet must also whitelist
                    this server&apos;s IP address. Test credentials take test payments only.
                  </p>
                  {secretField(form, "authorization", "Authorization token", {
                    description: "Stored encrypted — nobody can read it back, not even you.",
                  })}
                  {secretField(form, "secret", "Secret key")}
                  <FormField
                    control={form.control}
                    name="mode"
                    render={({ field }) => (
                      <FormItem className="mb-6">
                        <FormLabel>Credentials are for</FormLabel>
                        <Select value={field.value} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger className="h-10 w-full">
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="test">Test — no real money</SelectItem>
                            <SelectItem value="live">Live — real payments</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <SectionLabel>Billing address</SectionLabel>
                  <p className="m-0 mb-4" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                    TLPE asks for one with every payment; DGSports&apos; business address is sent so players don&apos;t have to type
                    theirs.
                  </p>
                  {textField(form, "billing.line1", "Street address", { required: true })}
                  {textField(form, "billing.line2", "Building, floor (optional)")}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
                    {textField(form, "billing.city", "City / municipality", { required: true })}
                    {textField(form, "billing.province", "Province / region", { required: true })}
                  </div>
                  {textField(form, "billing.zip", "ZIP code", { required: true, placeholder: "1200", className: "mb-6" })}

                  <SectionLabel>Billeroo (optional)</SectionLabel>
                  <p className="m-0 mb-4" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                    Every paid TLPE transaction is posted to Billeroo for AltPayNet&apos;s settlement. Until a token is saved,
                    posts wait.
                  </p>
                  {secretField(form, "billerooToken", "Billeroo Authorization token", {
                    required: false,
                    placeholder: billerooSaved ? "Saved — leave blank to keep it" : "",
                  })}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
                    {textField(form, "billerooSku", "SKU", { placeholder: "From AltPayNet" })}
                    {textField(form, "billerooServiceFee", "Service fee (₱)", { placeholder: "0.00" })}
                  </div>
                </>
              )}

              {(replacing || switching) && openCheckouts > 0 && (
                <p className="m-0 mt-1" style={{ fontSize: 13, color: "var(--color-warning)" }}>
                  {openCheckouts} unpaid checkout{openCheckouts === 1 ? " is" : "s are"} still open with the old keys —
                  they can&apos;t be paid after you change them, and their holds just run out.
                </p>
              )}
              {switching && (
                <p className="m-0 mt-2" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
                  Refunds of payments taken through {entity.provider === "tlpe" ? "TLPE" : "Xendit"} must then be done in
                  that account.
                </p>
              )}
              {serverError && (
                <p className="m-0 mt-5" style={{ fontSize: 13, color: "var(--color-error)" }}>
                  {serverError}
                </p>
              )}
            </div>

            <div
              className="flex justify-end gap-3 p-6 pt-5"
              style={{
                borderTop: "1px solid var(--color-line)",
                paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom))",
              }}
            >
              <Button type="button" variant="outline" size="lg" onClick={guardedClose}>
                Cancel
              </Button>
              <Button type="submit" size="lg" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? <Loader2 className="animate-spin" /> : <KeyRound />}
                {replacing ? "Replace keys" : "Connect"}
              </Button>
            </div>
          </form>
        </Form>
      </SheetContent>
    </Sheet>
  );
};

export default OnlinePaymentFormDrawer;
