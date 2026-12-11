import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { confirm } from "../../../../../store/confirmStore";
import { useDeleteFromCourtDrive } from "../../../../../services/requests/admin/courts";

/** The API's ranges (MANUAL_DRIVE_DELETE_HOURS in back/server/src/utils/driveKeep.js). */
const RANGES = [
  { hours: "24", label: "24 hours" },
  { hours: "48", label: "2 days" },
  { hours: "72", label: "3 days" },
  { hours: "168", label: "7 days" },
];

const muted = { fontSize: 13, color: "var(--color-text-secondary)" };

const videos = (count) => `${count} video${count === 1 ? "" : "s"}`;

/**
 * CR-065 (standalone): staff move the court's videos that have been on its
 * Google Drive at least the chosen time to the Drive's trash — on top of the
 * automatic deletion after the venue's keep time. Shown to court setup
 * writers on a connected court.
 *
 * Props: `court` — the court setup page's court (its `googleDrive.queue`
 * carries `olderThan`, `deleting`).
 */
const DeleteFromDrive = ({ court }) => {
  const [hours, setHours] = useState("24");
  const deleteMutation = useDeleteFromCourtDrive();
  const queue = court.googleDrive?.queue || {};
  const countFor = (value) => Number(queue.olderThan?.[value] || 0);
  const count = countFor(hours);
  const range = RANGES.find((option) => option.hours === hours) || RANGES[0];

  const handleDelete = async () => {
    const ok = await confirm({
      title: "Delete from Google Drive",
      description: `Move ${videos(count)} from ${court.name || "this court"} that ${count === 1 ? "has" : "have"} been on Google Drive for ${range.label} or more to the Drive's trash? Players can no longer open ${count === 1 ? "it" : "them"} from their game page. Google empties the trash after 30 days.`,
      confirmText: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteMutation.mutateAsync({
        courtId: court.courtId,
        olderThanHours: Number(hours),
      });
    } catch (error) {
      // the mutation's onError already surfaced a toast
      console.error("Delete from Google Drive error:", error);
    }
  };

  return (
    <div className="space-y-2">
      <div
        className="font-semibold"
        style={{ fontSize: 13, color: "var(--color-text-dark)" }}
      >
        Delete from Google Drive
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <Select
          value={hours}
          onValueChange={setHours}
          disabled={deleteMutation.isPending}
        >
          <SelectTrigger
            className="h-10 w-64"
            aria-label="Which videos to delete"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RANGES.map((option) => (
              <SelectItem key={option.hours} value={option.hours}>
                Older than {option.label} ({countFor(option.hours)})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          className="h-10"
          onClick={handleDelete}
          disabled={deleteMutation.isPending || count === 0}
        >
          {deleteMutation.isPending ? (
            <Loader2 className="animate-spin" />
          ) : (
            <Trash2 />
          )}
          Delete from Google Drive
        </Button>
      </div>
      <div style={muted}>
        {count === 0
          ? `Nothing on this court's Drive is older than ${range.label}.`
          : `${videos(count)} on this court's Drive ${count === 1 ? "is" : "are"} older than ${range.label}.`}{" "}
        Newer videos stay, and videos still go on their own after the
        venue&apos;s keep time.
      </div>
    </div>
  );
};

export default DeleteFromDrive;
