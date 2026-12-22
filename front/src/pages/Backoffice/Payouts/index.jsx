import { useState } from "react";
import { Banknote, CircleCheck, Filter, Hourglass, Loader2, ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import DataTable from "../../../components/DataTable";
import PageHeader from "../../../components/PageHeader";
import PaginationFooter from "../../../components/PaginationFooter";
import QueryErrorAlert from "../../../components/QueryErrorAlert";
import RefreshButton from "../../../components/RefreshButton";
import StatCard from "../../../components/StatCard";
import { decodeHTML } from "../../../utils/decode-html";
import { formatPeso } from "../../../utils/dynaCam";
import PayoutPaidDialog from "./components/PayoutPaidDialog";
import { monthText, usePayoutsPage } from "./hooks";

const ICON = { className: "w-4.25 h-4.25", strokeWidth: 1.8 };

const FilterLabel = ({ children }) => (
  <span
    className="uppercase"
    style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", color: "var(--color-text-muted)" }}
  >
    {children}
  </span>
);

/**
 * PLAN-015 phase B: what DGSports owes each company for the online payments it collected,
 * one statement per company per month, and what's been sent (outside the system).
 */
const PayoutsPage = () => {
  const {
    data,
    totals,
    pagination,
    companies,
    filters,
    setFilter,
    handleClearFilters,
    isLoading,
    isFetching,
    error,
    refetch,
    columns,
    handleTableChange,
    handleMake,
    isMaking,
    paying,
    handlePaidClose,
    lastMonth,
  } = usePayoutsPage();
  const [isFilterVisible, setIsFilterVisible] = useState(Boolean(filters.companyId));
  const hasActiveFilters = Boolean(filters.companyId || filters.status);
  const isEmpty = !isLoading && data.length === 0;
  const scope = filters.month ? monthText(filters.month) : "all months";

  return (
    <div className="p-4 sm:p-8 space-y-5">
      <PageHeader
        title="Payouts"
        subtitle="What DGSports owes each company for its players' online payments, after refunds and commission. Send the money as usual, then record it here."
        actions={
          <Button variant="outline" onClick={handleMake} disabled={isMaking}>
            {isMaking ? <Loader2 className="animate-spin" /> : <ReceiptText />}
            Make statements now
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <StatCard title="Net due" value={formatPeso(totals.netDue)} change={scope} icon={<ReceiptText {...ICON} />} />
        <StatCard title="Paid" value={formatPeso(totals.paid)} change="recorded" icon={<CircleCheck {...ICON} />} />
        <StatCard title="Balance" value={formatPeso(totals.balance)} change="still to send" icon={<Hourglass {...ICON} />} />
      </div>

      <div
        className="bg-surface overflow-hidden"
        style={{ border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)" }}
      >
        <div
          className="flex items-center justify-between gap-3 flex-wrap px-4.5 py-3.5"
          style={{ borderBottom: "1px solid var(--color-line)" }}
        >
          <div className="flex items-center gap-2 flex-wrap">
            <Input
              type="month"
              aria-label="Month"
              className="h-10 w-48"
              value={filters.month}
              max={lastMonth}
              onChange={(e) => setFilter("month", e.target.value)}
            />
            {filters.month ? (
              <button
                onClick={() => setFilter("month", "")}
                className="h-8 text-[13px] cursor-pointer hover:underline"
                style={{ color: "var(--color-link)" }}
              >
                All months
              </button>
            ) : (
              <span style={{ fontSize: 13, color: "var(--color-text-muted)" }}>All months</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <RefreshButton onRefresh={refetch} isFetching={isFetching} />
            <Button
              variant={isFilterVisible || hasActiveFilters ? "default" : "outline"}
              size="sm"
              onClick={() => setIsFilterVisible(!isFilterVisible)}
            >
              <Filter />
              Filters
            </Button>
          </div>
        </div>

        {isFilterVisible && (
          <div
            className="flex items-end gap-3 flex-wrap px-4.5 py-3.5"
            style={{ borderBottom: "1px solid var(--color-line)" }}
          >
            <div className="flex flex-col gap-1.5">
              <FilterLabel>Company</FilterLabel>
              <Select
                value={filters.companyId || "all"}
                onValueChange={(v) => setFilter("companyId", v === "all" ? "" : v)}
              >
                <SelectTrigger className="h-10 w-60">
                  <SelectValue placeholder="All companies" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All companies</SelectItem>
                  {companies.map((c) => (
                    <SelectItem key={c.companyId} value={c.companyId}>
                      {decodeHTML(c.name)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <FilterLabel>Status</FilterLabel>
              <Select value={filters.status || "all"} onValueChange={(v) => setFilter("status", v === "all" ? "" : v)}>
                <SelectTrigger className="h-10 w-50">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="Unpaid">Unpaid</SelectItem>
                  <SelectItem value="PartlyPaid">Partly paid</SelectItem>
                  <SelectItem value="Paid">Paid</SelectItem>
                  <SelectItem value="NothingDue">Nothing due</SelectItem>
                </SelectContent>
              </Select>
            </div>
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

        {/* An error keeps the toolbar (BUG-035) */}
        {error ? (
          <div className="p-4.5">
            <QueryErrorAlert error={error} title="Couldn't load payouts" onRetry={refetch} />
          </div>
        ) : isEmpty ? (
          <div className="flex flex-col items-center justify-center gap-2 py-20 text-center px-6">
            <Banknote className="w-6 h-6" style={{ color: "var(--color-text-muted)" }} />
            <p className="m-0" style={{ fontSize: 13.5, color: "var(--color-text-dark)" }}>
              No statements for {scope}
            </p>
            <p className="m-0 max-w-110" style={{ fontSize: 13, color: "var(--color-text-muted)" }}>
              Each month&apos;s statements are made on the 2nd, for every company whose players paid online. Use Make
              statements now to make last month&apos;s today.
            </p>
          </div>
        ) : (
          <>
            <DataTable
              dataSource={data}
              columns={columns}
              rowKey="payoutStatementId"
              loading={isLoading}
              scroll={{ x: 960 }}
            />
            <PaginationFooter pagination={pagination} onChange={handleTableChange} noun="statement" />
          </>
        )}
      </div>

      <PayoutPaidDialog
        key={paying ? `${paying.payoutStatementId}-${paying.balance}` : "none"}
        open={!!paying}
        statement={paying}
        onClose={handlePaidClose}
        onSuccess={handlePaidClose}
      />
    </div>
  );
};

export default PayoutsPage;
