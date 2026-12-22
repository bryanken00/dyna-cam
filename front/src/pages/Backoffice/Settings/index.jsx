import { ImageUp, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import PageHeader from "../../../components/PageHeader";
import QueryErrorAlert from "../../../components/QueryErrorAlert";
import SectionLabel from "../../../components/SectionLabel";
import Spinner from "../../../components/Spinner";
import { getImageUrl } from "../../../utils/upload";
import OnlinePaymentCard from "./components/OnlinePaymentCard";
import OnlinePaymentFormDrawer from "./components/OnlinePaymentFormDrawer";
import { CORNERS, OPACITIES, SIZES, useBackofficeSettings, useOnlinePaymentSettings } from "./hooks";

const card = {
  background: "var(--color-surface)",
  border: "1px solid var(--color-line)",
  borderRadius: "var(--radius-card)",
};
const muted = { fontSize: 12.5, color: "var(--color-text-muted)" };

/** Where the logo sits in the preview: the same corner and 2% margin as on the video. */
const cornerStyle = (corner) => ({
  position: "absolute",
  [corner?.startsWith("T") ? "top" : "bottom"]: "2%",
  [corner?.endsWith("L") ? "left" : "right"]: "2%",
});

/** A 16:9 stand-in for a court video with the logo laid over it. */
const WatermarkPreview = ({ logoUrl, corner, widthPercent, opacity }) => (
  <div
    className="relative w-full overflow-hidden"
    style={{
      aspectRatio: "16 / 9",
      background: "var(--color-brand-court)",
      borderRadius: "var(--radius-card)",
      border: "1px solid var(--color-line)",
    }}
  >
    {/* The court's lines, so the logo is seen on a court-like picture */}
    <div
      className="absolute"
      style={{
        inset: "12% 18%",
        border: "2px solid var(--color-brand-on-court)",
        opacity: 0.55,
      }}
    />
    <div
      className="absolute"
      style={{
        top: "12%",
        bottom: "12%",
        left: "50%",
        borderLeft: "2px solid var(--color-brand-on-court)",
        opacity: 0.55,
      }}
    />
    {logoUrl ? (
      <img
        src={getImageUrl(logoUrl)}
        alt="Watermark logo"
        style={{ ...cornerStyle(corner), width: `${widthPercent}%`, opacity: opacity / 100 }}
      />
    ) : (
      <span
        className="absolute inset-0 flex items-center justify-center"
        style={{ fontSize: 13, color: "var(--color-brand-on-court)" }}
      >
        Upload a logo to see it here
      </span>
    )}
  </div>
);

const SelectField = ({ form, name, label, options }) => (
  <FormField
    control={form.control}
    name={name}
    render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <Select value={String(field.value)} onValueChange={(v) => field.onChange(options.parse(v))}>
          <FormControl>
            <SelectTrigger className="h-10 w-full">
              <SelectValue />
            </SelectTrigger>
          </FormControl>
          <SelectContent>
            {options.items.map((o) => (
              <SelectItem key={o.value} value={String(o.value)}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FormMessage />
      </FormItem>
    )}
  />
);

const cornerOptions = { items: CORNERS, parse: (v) => v };
const sizeOptions = {
  items: SIZES.map((n) => ({ value: n, label: `${n}% of the video width` })),
  parse: Number,
};
const opacityOptions = {
  items: OPACITIES.map((n) => ({ value: n, label: n === 100 ? "100% (solid)" : `${n}%` })),
  parse: Number,
};

/**
 * CR-066: DGSports' online payment account — every company's players pay into it, and
 * DGSports pays each company its share outside the system.
 */
const OnlinePaymentSection = () => {
  const {
    payment,
    isLoading,
    error,
    refetch,
    drawerOpen,
    handleConnect,
    handleDrawerClose,
    handleCopyUrl,
    handleRetryBilleroo,
    handleDisconnect,
    isDisconnecting,
    isRetryingBilleroo,
  } = useOnlinePaymentSettings();

  return (
    <div className="p-6" style={card}>
      <SectionLabel>Online payment</SectionLabel>
      <p className="m-0 mb-4" style={muted}>
        DGSports&apos; own Xendit or TLPE account. Players at every company&apos;s venues pay into it,
        and refunds come out of it; DGSports pays each company its share outside the system.
        Companies don&apos;t set up online payment themselves.
      </p>
      {isLoading && <Spinner className="py-6" tip="Loading online payment…" />}
      {error && <QueryErrorAlert error={error} title="Couldn't load online payment" onRetry={refetch} />}
      <OnlinePaymentCard
        payment={payment}
        canWrite
        onConnect={handleConnect}
        onDisconnect={handleDisconnect}
        onCopy={handleCopyUrl}
        onRetryBilleroo={handleRetryBilleroo}
        isDisconnecting={isDisconnecting}
        isRetryingBilleroo={isRetryingBilleroo}
      />
      <OnlinePaymentFormDrawer
        open={drawerOpen}
        onClose={handleDrawerClose}
        onSuccess={handleDrawerClose}
        entity={payment}
      />
    </div>
  );
};

/** CR-065: the back office's Settings — DGSports' watermark on game videos and saves (CR-066: and online payment). */
const BackofficeSettings = () => {
  const {
    watermark,
    isLoading,
    error,
    refetch,
    form,
    preview,
    onSubmit,
    saving,
    uploading,
    removing,
    fileInputId,
    handlePickFile,
    handleRemoveLogo,
  } = useBackofficeSettings();

  if (isLoading) return <Spinner className="py-24" tip="Loading the settings…" />;
  if (error || !watermark) {
    return (
      <div className="p-4 sm:p-8">
        <QueryErrorAlert error={error} title="Couldn't load the settings" onRetry={refetch} />
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-8 space-y-5 max-w-3xl">
      <PageHeader title="Settings" subtitle="DGSports-wide settings for every company and venue." />

      <OnlinePaymentSection />

      <div className="p-6" style={card}>
        <SectionLabel>Video watermark</SectionLabel>
        <p className="m-0 mb-5" style={muted}>
          The DGSports logo burned into every new game video and save, on every camera, before the
          venue&apos;s recorder box sends it to Google Drive. A box that can&apos;t add it (no
          hardware video encoder, or older box software) still sends the video, without the logo —
          Admin shows it as &quot;No watermark&quot;. Videos made before stay as they are.
        </p>

        <WatermarkPreview
          logoUrl={watermark.logoUrl}
          corner={preview.corner}
          widthPercent={preview.widthPercent}
          opacity={preview.opacity}
        />

        <div className="flex items-center gap-2 flex-wrap mt-4">
          <Button asChild variant="outline" disabled={uploading}>
            <label htmlFor={fileInputId} style={{ cursor: "pointer" }}>
              {uploading ? <Loader2 className="animate-spin" /> : <ImageUp />}
              {watermark.logoUrl ? "Replace logo" : "Upload logo"}
            </label>
          </Button>
          {watermark.logoUrl && (
            <Button variant="ghost" onClick={handleRemoveLogo} disabled={removing}>
              <Trash2 />
              Remove logo
            </Button>
          )}
          <input
            id={fileInputId}
            type="file"
            accept="image/png"
            className="hidden"
            onChange={handlePickFile}
            // Clear first so picking the same file again still fires
            onClick={(e) => {
              e.currentTarget.value = "";
            }}
          />
        </div>
        <p className="m-0 mt-2" style={muted}>
          A PNG with a transparent background, at least 200 pixels wide, up to 1 MB. A white or light
          version reads best on a court.
        </p>

        <Form {...form}>
          <form onSubmit={onSubmit} className="space-y-5 mt-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <SelectField form={form} name="corner" label="Corner" options={cornerOptions} />
              <SelectField form={form} name="widthPercent" label="Size" options={sizeOptions} />
              <SelectField form={form} name="opacity" label="Opacity" options={opacityOptions} />
            </div>
            <FormField
              control={form.control}
              name="enabled"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-center gap-2">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        disabled={!watermark.logoUrl}
                        onCheckedChange={(v) => field.onChange(v === true)}
                      />
                    </FormControl>
                    <FormLabel className="m-0">Add the watermark to new game videos</FormLabel>
                  </div>
                  <FormDescription>
                    {watermark.logoUrl
                      ? "Boxes pick up a change within a minute; a game being made keeps what it started with."
                      : "Upload the logo first."}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="flex justify-end">
              <Button type="submit" size="lg" disabled={saving}>
                {saving && <Loader2 className="animate-spin" />}
                Save
              </Button>
            </div>
          </form>
        </Form>
      </div>
    </div>
  );
};

export default BackofficeSettings;
