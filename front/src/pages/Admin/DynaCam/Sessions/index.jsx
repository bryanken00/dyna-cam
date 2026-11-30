import { useState } from "react";
import { Link } from "react-router";
import dayjs from "dayjs";
import {
  CalendarClock,
  CalendarDays,
  CircleAlert,
  Clapperboard,
  Filter,
  Radio,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PAYMENT_FILTERS, useSessionHooks } from "./hooks";
import SessionDetailSheet from "./components/SessionDetailSheet";
import PairDeviceFormModal from "./components/PairDeviceFormModal";
import AddTimeFormModal from "./components/AddTimeFormModal";
import GameDriveDialog from "./components/GameDriveDialog";
import PairingKeyDialog from "../../../../components/PairingKeyDialog";
import PageHeader from "../../../../components/PageHeader";
import PaginationFooter from "../../../../components/PaginationFooter";
import StatCard from "../../../../components/StatCard";
import RefreshButton from "../../../../components/RefreshButton";
import SearchInput from "../../../../components/SearchInput";
import SearchableSelect from "../../../../components/SearchableSelect";
import DataTable from "../../../../components/DataTable";
import FilterField from "../../../../components/FilterField";
import { BOOKINGS_PATH, manilaNow } from "../../../../utils/dynaCam";

const ALL = "all";
/** CR-016: a recording game this close to its end counts as "Ending soon". */
const ENDING_SOON_MINUTES = 10;
const STATUSES = [
  "Waiting",
  "Scheduled",
  "Recording",
  "Processing",
  "Ready",
  "Failed",
  "Cancelled",
];

const SessionsPage = () => {
  const {
    data,
    pagination,
    filters,
    isLoading,
    isFetching,
    error,
    refetch,
    canWrite,
    venueOptions,
    courtOptions,
    columns,
    handleTableChange,
    handleSearch,
    handleFilterChange,
    handleClearFilters,
    detailSessionId,
    handleDetailClose,
    pairTarget,
    handlePairDevice,
    handlePairFormClose,
    handlePairFormSuccess,
    pairingKey,
    handlePairingKeyClose,
    addTimeTarget,
    handleAddTimeClose,
    driveTarget,
    driveSession,
    handleDriveClose,
  } = useSessionHooks();

  // Open when the page was opened with a filter (CR-023: the Dashboard's "Not paid yet")
  const [isFilterVisible, setIsFilterVisible] = useState(() => Boolean(filters.payment));

  const totalSessions = pagination?.total || 0;
  const recording = data?.filter((s) => s.status === "Recording").length || 0;
  // CR-016: recording games that stop by themselves within 10 minutes (Add time?)
  // BUG-026: endAt is Manila wall-clock time — compare with Manila "now"
  const now = manilaNow();
  const manilaNowAt = dayjs(`${now.date} ${now.time}`);
  const endingSoon =
    data?.filter(
      (s) =>
        s.status === "Recording" &&
        s.endAt &&
        dayjs(s.endAt).diff(manilaNowAt, "minute") < ENDING_SOON_MINUTES,
    ).length || 0;

  const hasPanelFilters = Boolean(
    filters.venueId || filters.courtId || filters.status || filters.payment,
  );
  const hasActiveFilters = Boolean(filters.search) || hasPanelFilters;
  const isEmpty = !isLoading && (data?.length || 0) === 0;

  return (
    <div className="p-8 space-y-5">
      {/* 1. HEADER */}
      <PageHeader
        title="Sessions"
        subtitle="Every game recorded on your courts. A game starts when its booking checks in — at the court's QR, or from the booking in Bookings. Pair the phone or tablet there for the player, add time while it records; the player gets the whole game on one link."
        actions={
          // CR-039: no New game — games start from bookings (walk-ins: a desk booking, then Check in)
          <Button asChild variant="outline">
            <Link to={BOOKINGS_PATH}>
              <CalendarDays />
              Bookings
            </Link>
          </Button>
        }
      />

      {/* 2. STAT CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        <StatCard
          title={hasActiveFilters ? "Matching sessions" : "Total sessions"}
          value={totalSessions}
          change={hasActiveFilters ? "with these filters" : "all time"}
          icon={<Clapperboard className="w-4.25 h-4.25" strokeWidth={1.8} />}
        />
        <StatCard
          title="Recording now"
          value={recording}
          change="on this page"
          icon={<Radio className="w-4.25 h-4.25" strokeWidth={1.8} />}
        />
        <StatCard
          title="Ending soon"
          value={endingSoon}
          change={`stop within ${ENDING_SOON_MINUTES} min`}
          icon={<CalendarClock className="w-4.25 h-4.25" strokeWidth={1.8} />}
        />
      </div>

      {/* 3. TABLE CARD */}
      <div
        className="bg-surface overflow-hidden"
        style={{
          border: "1px solid var(--color-line)",
          borderRadius: "var(--radius-card)",
        }}
      >
        {/* Toolbar */}
        <div
          className="flex items-center justify-between gap-3 flex-wrap px-4.5 py-3.5"
          style={{ borderBottom: "1px solid var(--color-line)" }}
        >
          <SearchInput
            value={filters.search}
            onChange={handleSearch}
            placeholder="Filter by player, court, venue or game code…"
          />
          <div className="flex items-center gap-2">
            <RefreshButton onRefresh={refetch} isFetching={isFetching} />
            <Button
              variant={isFilterVisible || hasPanelFilters ? "default" : "outline"}
              size="sm"
              onClick={() => setIsFilterVisible(!isFilterVisible)}
            >
              <Filter />
              Filters
            </Button>
          </div>
        </div>

        {/* Filter row */}
        {isFilterVisible && (
          <div
            className="flex items-end gap-3 flex-wrap px-4.5 py-3.5"
            style={{ borderBottom: "1px solid var(--color-line)" }}
          >
            <FilterField label="Venue">
              <SearchableSelect
                className="w-56"
                value={filters.venueId || ALL}
                onValueChange={(v) =>
                  handleFilterChange("venueId", v === ALL ? "" : v)
                }
                options={[{ value: ALL, label: "All venues" }, ...venueOptions]}
              />
            </FilterField>
            <FilterField label="Court">
              <SearchableSelect
                className="w-56"
                value={filters.courtId || ALL}
                onValueChange={(v) =>
                  handleFilterChange("courtId", v === ALL ? "" : v)
                }
                options={[{ value: ALL, label: "All courts" }, ...courtOptions]}
              />
            </FilterField>
            <FilterField label="Status">
              <Select
                value={filters.status || ALL}
                onValueChange={(v) =>
                  handleFilterChange("status", v === ALL ? "" : v)
                }
              >
                <SelectTrigger className="h-10 w-44">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All statuses</SelectItem>
                  {STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FilterField>
            {/* CR-023: Unpaid / Paid / Free (CR-015) */}
            <FilterField label="Payment">
              <Select
                value={filters.payment || ALL}
                onValueChange={(v) =>
                  handleFilterChange("payment", v === ALL ? "" : v)
                }
              >
                <SelectTrigger className="h-10 w-36">
                  <SelectValue placeholder="All payments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All payments</SelectItem>
                  {PAYMENT_FILTERS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FilterField>
            {hasActiveFilters && (
              <button
                onClick={handleClearFilters}
                className="h-8 text-[13px] cursor-pointer hover:underline"
                style={{ color: "var(--color-link)" }}
              >
                Clear all
              </button>
            )}
          </div>
        )}

        {/* Table + custom pagination footer — an error keeps the toolbar (BUG-035) */}
        {error ? (
          <div className="p-4.5">
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>Error loading sessions</AlertTitle>
              <AlertDescription>
                {error.response?.data?.message ||
                  error.message ||
                  "Failed to load sessions. Please try again."}
              </AlertDescription>
            </Alert>
          </div>
        ) : isEmpty ? (
          <div className="flex flex-col items-center justify-center gap-4 py-20 text-center">
            <p style={{ fontSize: 13.5, color: "var(--color-text-muted)" }}>
              {hasActiveFilters
                ? "No sessions match these filters"
                : "No games yet"}
            </p>
            {!hasActiveFilters && (
              <p className="m-0 -mt-2" style={{ fontSize: 13, color: "var(--color-text-muted)" }}>
                A game appears here when a booking checks in.
              </p>
            )}
          </div>
        ) : (
          <>
            <DataTable
              dataSource={data}
              columns={columns}
              rowKey="sessionId"
              loading={isLoading}
              scroll={{ x: 1000 }}
            />
            <PaginationFooter
              pagination={pagination}
              onChange={handleTableChange}
              noun="session"
            />
          </>
        )}
      </div>

      {/* 4. DRAWER / DIALOG / SHEET */}
      <SessionDetailSheet
        open={!!detailSessionId}
        sessionId={detailSessionId}
        canWrite={canWrite}
        onClose={handleDetailClose}
        onPairDevice={handlePairDevice}
      />

      {/* Pair a device: name it, then show its 6-digit key */}
      <PairDeviceFormModal
        open={!!pairTarget}
        entity={pairTarget}
        onClose={handlePairFormClose}
        onSuccess={handlePairFormSuccess}
      />

      <PairingKeyDialog
        key={pairingKey?.code || "none"}
        open={!!pairingKey}
        pairingKey={pairingKey}
        onClose={handlePairingKeyClose}
      />

      {/* CR-001: a finished game's Google Drive folder as a QR + link */}
      <GameDriveDialog
        open={!!driveTarget}
        session={driveSession}
        onClose={handleDriveClose}
        canWrite={canWrite}
      />

      {/* CR-016: more time for a recording game */}
      <AddTimeFormModal
        open={!!addTimeTarget}
        session={addTimeTarget}
        onClose={handleAddTimeClose}
        onSuccess={handleAddTimeClose}
      />
    </div>
  );
};

export default SessionsPage;
