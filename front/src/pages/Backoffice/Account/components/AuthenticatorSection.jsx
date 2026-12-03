import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import dayjs from "dayjs";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";

import RecoveryCodes from "../../../../components/RecoveryCodes";
import SectionLabel from "../../../../components/SectionLabel";
import {
  useGetBackofficeMe,
  useRegenerateRecoveryCodes,
} from "../../../../services/requests/backoffice/auth";

const schema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code from your authenticator app"),
});

/**
 * CR-056: the super admin's authenticator — when it was set up, how many recovery
 * codes are left, and new codes (with a code from the app; shown once). A lost
 * phone is reset by another super admin (Super admins → Reset authenticator).
 */
const AuthenticatorSection = () => {
  const [newCodes, setNewCodes] = useState(null);
  const { data } = useGetBackofficeMe();
  const { mutate, isPending } = useRegenerateRecoveryCodes();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { code: "" } });
  const admin = data?.data?.admin;

  const onSubmit = ({ code }) => {
    mutate(
      { code },
      {
        onSuccess: (response) => {
          setNewCodes(response.data.recoveryCodes);
          form.reset({ code: "" });
        },
        onError: (error) => {
          if (error.response?.data?.code === "TOTP_INVALID") {
            form.setError("code", { message: error.response.data.message });
          }
        },
      },
    );
  };

  return (
    <div
      className="p-6 space-y-5"
      style={{ background: "var(--color-surface)", border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)" }}
    >
      <SectionLabel>Authenticator app</SectionLabel>

      <div className="flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "var(--color-success)" }} />
        <div style={{ fontSize: 14, color: "var(--color-text-secondary)" }}>
          <div style={{ color: "var(--color-text-dark)", fontWeight: 500 }}>Two-step sign-in is on</div>
          {admin?.totpEnabledAt && <div>Set up {dayjs(admin.totpEnabledAt).format("MMM D, YYYY")}.</div>}
          {typeof admin?.recoveryCodesLeft === "number" && (
            <div>
              {admin.recoveryCodesLeft} of 10 recovery codes left.
              {admin.recoveryCodesLeft <= 3 && " Make new ones below."}
            </div>
          )}
          <div style={{ fontSize: 12.5, color: "var(--color-text-muted)", marginTop: 4 }}>
            Lost your phone and your recovery codes? Another super admin can reset your authenticator.
          </div>
        </div>
      </div>

      {newCodes ? (
        <div className="space-y-3">
          <RecoveryCodes codes={newCodes} />
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={() => setNewCodes(null)}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} autoComplete="off" className="space-y-4">
            <FormField
              control={form.control}
              name="code"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>New recovery codes — code from your authenticator app</FormLabel>
                  <FormControl>
                    <Input
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      placeholder="123456"
                      className="h-10 max-w-48"
                      style={{ fontFamily: "var(--font-mono)", letterSpacing: "0.08em" }}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="flex justify-end">
              <Button type="submit" variant="outline" disabled={isPending}>
                {isPending && <Loader2 className="animate-spin" />}
                Make new recovery codes
              </Button>
            </div>
          </form>
        </Form>
      )}
    </div>
  );
};

export default AuthenticatorSection;
