import { useId } from "react";
import { CircleAlert, ImageUp, Loader2, RotateCw, Trash2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import SectionLabel from "../../../components/SectionLabel";
import Spinner from "../../../components/Spinner";
import StatusDot from "../../../components/StatusDot";
import { getImageUrl } from "../../../utils/upload";
import { BOX_WATERMARK, CORNERS, OPACITIES, SIZES, slotFields, useWatermarkPage } from "./hooks";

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

/** A 16:9 stand-in for a court video with the logos laid over it (CR-066: up to two). */
const WatermarkPreview = ({ logos }) => (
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
    {logos.length > 0 ? (
      logos.map((logo) => (
        <img
          key={logo.slot}
          src={getImageUrl(logo.logoUrl)}
          alt={`Watermark logo ${logo.slot}`}
          style={{
            ...cornerStyle(logo.corner),
            width: `${logo.widthPercent}%`,
            opacity: logo.opacity / 100,
          }}
        />
      ))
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

const SelectField = ({ form, name, label, options, disabled }) => (
  <FormField
    control={form.control}
    name={name}
    render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <Select
          value={String(field.value)}
          onValueChange={(v) => field.onChange(options.parse(v))}
          disabled={disabled}
        >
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

/** CR-066: one logo — its thumbnail, upload / replace / remove, and where it goes. */
const LogoSlot = ({ slot, logo, form, canWrite, uploading, removing, onPick, onRemove }) => {
  const inputId = useId();
  const names = slotFields(slot);
  return (
    <div className="p-4" style={{ border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)" }}>
      <div className="flex items-center gap-3 flex-wrap">
        <div
          className="flex items-center justify-center shrink-0"
          style={{
            width: 72,
            height: 48,
            background: "var(--color-brand-court)",
            borderRadius: 6,
          }}
        >
          {logo?.logoUrl ? (
            <img
              src={getImageUrl(logo.logoUrl)}
              alt={`Logo ${slot}`}
              style={{ maxWidth: 64, maxHeight: 40, objectFit: "contain" }}
            />
          ) : (
            <span style={{ fontSize: 11, color: "var(--color-brand-on-court)" }}>None</span>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div style={{ fontWeight: 600, color: "var(--color-text-primary)" }}>Logo {slot}</div>
          <div style={muted}>
            {logo?.logoUrl ? "On the video" : slot === 1 ? "Not uploaded" : "Optional — e.g. the venue's own logo"}
          </div>
        </div>
        {canWrite && (
          <div className="flex items-center gap-1">
            <Button asChild variant="outline" size="sm" disabled={uploading}>
              <label htmlFor={inputId} style={{ cursor: "pointer" }}>
                {uploading ? <Loader2 className="animate-spin" /> : <ImageUp />}
                {logo?.logoUrl ? "Replace" : "Upload"}
              </label>
            </Button>
            {logo?.logoUrl && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onRemove(slot)}
                disabled={removing}
                aria-label={`Remove logo ${slot}`}
              >
                {removing ? <Loader2 className="animate-spin" /> : <Trash2 />}
                Remove
              </Button>
            )}
            <input
              id={inputId}
              type="file"
              accept="image/png"
              className="hidden"
              onChange={(e) => onPick(slot, e)}
              // Clear first so picking the same file again still fires
              onClick={(e) => {
                e.currentTarget.value = "";
              }}
            />
          </div>
        )}
      </div>
      {logo?.logoUrl && (
        <div className="grid gap-4 sm:grid-cols-3 mt-4">
          <SelectField form={form} name={names.corner} label="Corner" options={cornerOptions} disabled={!canWrite} />
          <SelectField form={form} name={names.widthPercent} label="Size" options={sizeOptions} disabled={!canWrite} />
          <SelectField form={form} name={names.opacity} label="Opacity" options={opacityOptions} disabled={!canWrite} />
        </div>
      )}
    </div>
  );
};

/** CR-066: whether each recorder box adds the watermark, from its last heartbeat. */
const RecorderBoxes = ({ boxes }) => (
  <div className="p-6" style={card}>
    <SectionLabel>Recorder box</SectionLabel>
    {boxes.length === 0 ? (
      <p className="m-0" style={muted}>
        No recorder box has started yet. Once it runs, this shows whether it adds the watermark.
      </p>
    ) : (
      <ul className="m-0 p-0 space-y-3" style={{ listStyle: "none" }}>
        {boxes.map((box) => {
          const state = BOX_WATERMARK[box.watermark] || BOX_WATERMARK.unknown;
          return (
            <li key={box.name} className="flex flex-col gap-1">
              <StatusDot tone={box.online ? state.tone : "muted"}>
                <span style={{ color: "var(--color-text-primary)", fontWeight: 500 }}>{box.name}</span>
                {box.online ? "" : " · offline"}
              </StatusDot>
              <span style={{ ...muted, paddingLeft: 15 }}>{state.text}</span>
            </li>
          );
        })}
      </ul>
    )}
  </div>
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

/** CR-066 (standalone): Admin → Watermark — the logo on game videos and saves. */
const Watermark = () => {
  const {
    watermark,
    logos,
    hasLogo,
    boxes,
    canWrite,
    isLoading,
    error,
    refetch,
    form,
    preview,
    onSubmit,
    saving,
    uploadingSlot,
    removingSlot,
    handlePickFile,
    handleRemoveLogo,
  } = useWatermarkPage();

  if (isLoading) return <Spinner className="py-24" tip="Loading the watermark…" />;
  if (error || !watermark) {
    return (
      <div className="p-4 sm:p-8">
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Couldn&apos;t load the watermark</AlertTitle>
          <AlertDescription>
            {error?.response?.data?.message || error?.message || "Please try again."}
          </AlertDescription>
        </Alert>
        <Button variant="outline" className="mt-4" onClick={() => refetch()}>
          <RotateCw />
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-8 space-y-5 max-w-3xl">
      <PageHeader title="Watermark" subtitle="The logo on every game video players get." />

      <div className="p-6" style={card}>
        <SectionLabel>Video watermark</SectionLabel>
        <p className="m-0 mb-5" style={muted}>
          The logo burned into every new game video and save, on every camera, before the
          venue&apos;s recorder box sends it to Google Drive. A box that can&apos;t add it (no
          hardware video encoder, or older box software) still sends the video, without the logo —
          Sessions shows it as &quot;No watermark&quot;. Videos made before stay as they are.
        </p>

        <WatermarkPreview
          logos={logos
            .filter((logo) => logo.logoUrl)
            .map((logo) => {
              const names = slotFields(logo.slot);
              return {
                slot: logo.slot,
                logoUrl: logo.logoUrl,
                corner: preview[names.corner],
                widthPercent: preview[names.widthPercent],
                opacity: preview[names.opacity],
              };
            })}
        />
        {canWrite && (
          <p className="m-0 mt-2" style={muted}>
            Up to two logos, each in its own corner — for example DiGiSports Cam on the right and
            the venue&apos;s on the left. Each a PNG with a transparent background, at least 200
            pixels wide, up to 1 MB. A white or light version reads best on a court.
          </p>
        )}

        <Form {...form}>
          <form onSubmit={onSubmit} className="space-y-5 mt-5">
            <div className="space-y-3">
              {[1, 2].map((slot) => (
                <LogoSlot
                  key={slot}
                  slot={slot}
                  logo={logos.find((logo) => logo.slot === slot)}
                  form={form}
                  canWrite={canWrite}
                  uploading={uploadingSlot === slot}
                  removing={removingSlot === slot}
                  onPick={handlePickFile}
                  onRemove={handleRemoveLogo}
                />
              ))}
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
                        disabled={!hasLogo || !canWrite}
                        onCheckedChange={(v) => field.onChange(v === true)}
                      />
                    </FormControl>
                    <FormLabel className="m-0">Add the watermark to new game videos</FormLabel>
                  </div>
                  <FormDescription>
                    {hasLogo
                      ? "Boxes pick up a change within a minute; a game being made keeps what it started with."
                      : "Upload a logo first."}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            {canWrite && (
              <div className="flex justify-end">
                <Button type="submit" size="lg" disabled={saving}>
                  {saving && <Loader2 className="animate-spin" />}
                  Save
                </Button>
              </div>
            )}
          </form>
        </Form>
      </div>

      <RecorderBoxes boxes={boxes} />
    </div>
  );
};

export default Watermark;
