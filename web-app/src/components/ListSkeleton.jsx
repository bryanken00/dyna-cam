import { Skeleton } from "@/components/ui/skeleton";

/** PLAN-009: card-shaped placeholders while a list loads (instead of a spinner). */
const ListSkeleton = ({ rows = 4, grid = false }) => (
  <ul className={`m-0 p-0 list-none ${grid ? "grid grid-cols-1 gap-3 lg:grid-cols-2" : "space-y-3"}`} aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }, (_, i) => (
      <li
        key={i}
        className="p-4 flex items-center gap-3.5"
        style={{ background: "var(--color-surface)", border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)" }}
      >
        <Skeleton className="h-14 w-14 shrink-0 rounded-xl" />
        <span className="flex-1 space-y-2">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="h-3 w-1/3" />
        </span>
      </li>
    ))}
  </ul>
);

export default ListSkeleton;
