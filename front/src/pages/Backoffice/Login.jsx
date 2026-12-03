import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { toast } from "sonner";
import { KeyRound, Mail, Shield, Smartphone } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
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
import AuthHeading from "../../components/AuthHeading";
import AuthLayout from "../../components/AuthLayout";
import PasswordInput from "../../components/PasswordInput";
import RecoveryCodes from "../../components/RecoveryCodes";
import {
  startBackofficeSession,
  useBackofficeTotpSetup,
  useBackofficeTotpSignIn,
  useLoginBackoffice,
} from "../../services/requests/backoffice/auth";

const passwordSchema = z.object({
  email: z.string().trim().min(1, "Please enter your email address").email("Please enter a valid email address"),
  password: z.string().min(1, "Please enter your password"),
});

// A 6-digit code, or (signing in) a recovery code like ABCDE-FGHIJ
const codeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(6, "Enter the 6-digit code from your authenticator app")
    .max(20, "That code is too long")
    .regex(/^[A-Za-z0-9 -]+$/, "Use only letters, digits and dashes"),
});
const setupCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code from your authenticator app"),
});

const errorMessage = (error) => error.response?.data?.message || "Unable to sign in. Please try again.";

/** The second step's code field (shared by sign-in and set-up). */
const CodeForm = ({ schema, label, placeholder, submitText, pendingText, isPending, onSubmit, onBack }) => {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { code: "" } });
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit((values) => onSubmit(values, form))} className="space-y-5">
        <FormField
          control={form.control}
          name="code"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{label}</FormLabel>
              <FormControl>
                <Input
                  autoComplete="one-time-code"
                  inputMode="text"
                  autoFocus
                  placeholder={placeholder}
                  className="h-10"
                  style={{ fontFamily: "var(--font-mono)", letterSpacing: "0.08em" }}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" size="lg" className="w-full" disabled={isPending}>
          {isPending ? pendingText : submitText}
        </Button>
        <Button type="button" variant="ghost" className="w-full" onClick={onBack}>
          Use a different account
        </Button>
      </form>
    </Form>
  );
};

/**
 * PLAN-008 phase B: the back office's sign-in (DGSports super admins only).
 * CR-056: two steps — the password, then a code from an authenticator app. On the
 * first sign-in the admin sets one up (QR code), then sees 10 recovery codes once.
 */
const BackofficeLogin = () => {
  // step: "password" → "code" | "setup" → ("codes": recovery codes after set-up)
  const [step, setStep] = useState("password");
  const [challenge, setChallenge] = useState(null);
  const [setup, setSetup] = useState(null);
  const [newSession, setNewSession] = useState(null);

  const login = useLoginBackoffice();
  const totpSignIn = useBackofficeTotpSignIn();
  const totpSetup = useBackofficeTotpSetup();
  const passwordForm = useForm({
    resolver: zodResolver(passwordSchema),
    defaultValues: { email: "", password: "" },
  });

  const startOver = () => {
    setStep("password");
    setChallenge(null);
    setSetup(null);
    passwordForm.reset({ email: passwordForm.getValues("email"), password: "" });
  };

  const onPassword = (values) => {
    login.mutate(values, {
      onSuccess: (response) => {
        const data = response.data;
        setChallenge(data.challenge);
        setSetup(data.setup || null);
        setStep(data.setupRequired ? "setup" : "code");
      },
      onError: (error) => toast.error(errorMessage(error)),
    });
  };

  // The challenge lasts 5 minutes: after that, the password again
  const onCodeError = (error, form) => {
    const code = error.response?.data?.code;
    if (code === "TOTP_INVALID") {
      form.setError("code", { message: error.response.data.message });
      return;
    }
    toast.error(errorMessage(error));
    if (code === "TOKEN_INVALID" || code === "TOKEN_EXPIRED") startOver();
  };

  const onCode = ({ code }, form) =>
    totpSignIn.mutate({ challenge, code }, { onError: (error) => onCodeError(error, form) });

  const onSetupCode = ({ code }, form) =>
    totpSetup.mutate(
      { challenge, code },
      {
        onSuccess: (response) => {
          setNewSession(response.data);
          setStep("codes");
        },
        onError: (error) => onCodeError(error, form),
      },
    );

  return (
    <AuthLayout>
      {step === "password" && (
        <>
          <AuthHeading title="Back office" subtitle="DGSports only — onboard and manage companies." />
          <Form {...passwordForm}>
            <form onSubmit={passwordForm.handleSubmit(onPassword)} className="space-y-5">
              <FormField
                control={passwordForm.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email Address</FormLabel>
                    <div className="relative">
                      <Mail
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                        style={{ color: "var(--color-text-muted)" }}
                      />
                      <FormControl>
                        <Input
                          type="email"
                          autoComplete="username"
                          autoFocus
                          placeholder="Enter your email"
                          className="h-10 pl-9"
                          {...field}
                        />
                      </FormControl>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={passwordForm.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <PasswordInput autoComplete="current-password" placeholder="Enter your password" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button type="submit" size="lg" className="w-full" disabled={login.isPending}>
                {login.isPending ? "Signing in…" : "Continue"}
              </Button>
            </form>
          </Form>
        </>
      )}

      {step === "code" && (
        <>
          <AuthHeading
            icon={Smartphone}
            title="Enter your code"
            subtitle="Open your authenticator app and type the 6-digit code for DGSports. Lost your phone? Use one of your recovery codes."
          />
          <CodeForm
            schema={codeSchema}
            label="Code"
            placeholder="123456 or ABCDE-FGHIJ"
            submitText="Sign in"
            pendingText="Checking…"
            isPending={totpSignIn.isPending}
            onSubmit={onCode}
            onBack={startOver}
          />
        </>
      )}

      {step === "setup" && setup && (
        <>
          <AuthHeading
            icon={Smartphone}
            title="Set up your authenticator"
            subtitle="Back-office sign-in needs a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…). Scan this QR code with it, then type the code it shows."
          />
          <div className="flex flex-col items-center gap-3 mb-6">
            <div className="p-2" style={{ background: "var(--color-surface)", borderRadius: 12, border: "1px solid var(--color-line)" }}>
              <QRCodeSVG value={setup.otpauthUri} size={176} level="M" marginSize={1} title="Authenticator QR code" />
            </div>
            <div className="text-center">
              <div style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>Can't scan it? Enter this key instead:</div>
              <code
                className="select-all break-all"
                style={{ fontFamily: "var(--font-mono)", fontSize: 13, color: "var(--color-text-dark)" }}
              >
                {setup.secret.replace(/(.{4})/g, "$1 ").trim()}
              </code>
            </div>
          </div>
          <CodeForm
            schema={setupCodeSchema}
            label="Code from the app"
            placeholder="123456"
            submitText="Turn it on"
            pendingText="Checking…"
            isPending={totpSetup.isPending}
            onSubmit={onSetupCode}
            onBack={startOver}
          />
        </>
      )}

      {step === "codes" && newSession && (
        <>
          <AuthHeading
            icon={KeyRound}
            title="Save your recovery codes"
            subtitle="Your authenticator is on. If you lose your phone, sign in with one of these codes instead."
          />
          <RecoveryCodes codes={newSession.recoveryCodes} />
          <Button type="button" size="lg" className="w-full mt-6" onClick={() => startBackofficeSession(newSession)}>
            I've saved them — continue
          </Button>
        </>
      )}

      <div
        className="mt-7 pt-5 flex items-center justify-center gap-2"
        style={{ borderTop: "1px solid var(--color-line)" }}
      >
        <Shield className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--color-text-muted)" }} />
        <span style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>Secured back-office access</span>
      </div>
    </AuthLayout>
  );
};

export default BackofficeLogin;
