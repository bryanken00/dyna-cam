import { Copy, PlugZap, RotateCw, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";

const LABEL = { xendit: "Xendit", tlpe: "TLPE" };

/** A URL to give the provider, with a copy button. */
const CopyRow = ({ label, url, onCopy, ariaLabel }) => (
  <div className="mt-2 flex items-center gap-2 min-w-0" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
    <span className="shrink-0">{label}</span>
    <code className="truncate" style={{ fontFamily: "var(--font-mono)" }}>
      {url}
    </code>
    <Button type="button" variant="ghost" size="icon" className="size-7 shrink-0" onClick={onCopy} aria-label={ariaLabel}>
      <Copy className="size-3.5" />
    </Button>
  </div>
);

/** PLAN-012: Billeroo posting for TLPE — connected or not, and posts waiting or failed. */
const BillerooLine = ({ billeroo, canWrite, onRetry, isRetrying }) => {
  const { connected, posted, queued, failed, lastError } = billeroo;
  const parts = [connected ? "connected" : "not connected — paid transactions wait until its token is added"];
  if (connected) parts.push(`${posted} posted`);
  if (queued) parts.push(`${queued} waiting`);
  if (failed) parts.push(`${failed} failed`);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1" style={{ fontSize: 12.5 }}>
      <span style={{ color: failed ? "var(--color-error)" : "var(--color-text-muted)" }}>Billeroo: {parts.join(" · ")}</span>
      {failed > 0 && lastError && (
        <span className="truncate" style={{ color: "var(--color-text-muted)" }} title={lastError}>
          ({lastError})
        </span>
      )}
      {canWrite && failed > 0 && (
        <Button type="button" variant="outline" size="sm" className="h-7" onClick={onRetry} disabled={isRetrying}>
          <RotateCw />
          Post again
        </Button>
      )}
    </div>
  );
};

const statusOf = ({ provider, source, mode, sandbox }) => {
  if (sandbox && provider !== "tlpe") return "Test checkout on this server — no real money moves";
  if (source === "platform") return `Connected · ${mode === "live" ? "live" : "test mode"}`;
  if (source === "env") return "Using the server's Xendit keys (back/.env) — connect DGSports' account here to manage it";
  return "Not connected — no venue can take online bookings until a payment provider is connected";
};

/**
 * CR-066: DGSports' own online-payment account in Back office → Settings (moved from
 * Admin → Payments, where each company connected its own) — connected or not, test or
 * live, and the URL to give the provider. Every company's players pay into it.
 * PLAN-012: Xendit or TLPE; for TLPE also its payment methods and Billeroo posting.
 * Props: `{ payment, canWrite, onConnect, onDisconnect, onCopy, onRetryBilleroo,
 *   isDisconnecting, isRetryingBilleroo }`.
 */
const OnlinePaymentCard = ({
  payment,
  canWrite,
  onConnect,
  onDisconnect,
  onCopy,
  onRetryBilleroo,
  isDisconnecting,
  isRetryingBilleroo,
}) => {
  if (!payment) return null;
  const { provider, source, connected, webhookUrl, tlpe, billeroo } = payment;
  const isTlpe = provider === "tlpe";

  return (
    <div
      className="p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      style={{ borderRadius: 14, border: "1px solid var(--color-line)", background: "var(--color-surface-raised)" }}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2" style={{ fontSize: 15, fontWeight: 600, color: "var(--color-text-dark)" }}>
          <PlugZap className="size-4.5" style={{ color: connected ? "var(--color-success)" : "var(--color-warning)" }} />
          Online payment ({LABEL[provider] || "Xendit"})
        </div>
        <div className="mt-0.5" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
          {statusOf(payment)}
        </div>
        {!isTlpe && source !== "none" && webhookUrl && (
          <CopyRow
            label="Webhook URL for Xendit:"
            url={webhookUrl}
            onCopy={() => onCopy(webhookUrl, "Webhook URL copied — paste it into Xendit → Settings → Webhooks")}
            ariaLabel="Copy the webhook URL"
          />
        )}
        {isTlpe && (
          <>
            <div className="mt-2" style={{ fontSize: 12.5, color: tlpe?.methodsError ? "var(--color-error)" : "var(--color-text-muted)" }}>
              {tlpe?.methodsError || `Players pick from: ${(tlpe?.methods || []).map((m) => m.label).join(", ") || "—"}`}
            </div>
            {tlpe?.notificationUrl && (
              <CopyRow
                label="Notification URL for AltPayNet:"
                url={tlpe.notificationUrl}
                onCopy={() => onCopy(tlpe.notificationUrl, "Notification URL copied — send it to AltPayNet to register")}
                ariaLabel="Copy the notification URL"
              />
            )}
            {billeroo && (
              <BillerooLine billeroo={billeroo} canWrite={canWrite} onRetry={onRetryBilleroo} isRetrying={isRetryingBilleroo} />
            )}
          </>
        )}
      </div>
      {canWrite && (
        <div className="flex gap-2 shrink-0">
          {source === "platform" && (
            <Button type="button" variant="outline" size="sm" onClick={onDisconnect} disabled={isDisconnecting}>
              <Unplug />
              Disconnect
            </Button>
          )}
          <Button type="button" size="sm" onClick={onConnect}>
            <PlugZap />
            {source === "platform" ? "Change keys" : "Connect"}
          </Button>
        </div>
      )}
    </div>
  );
};

export default OnlinePaymentCard;
