import { ArrowLeft, Banknote, CircleAlert, Download, Loader2, RotateCcw } from "lucide-react";
import { Link } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import DataTable from "../../../components/DataTable";
import PageHeader from "../../../components/PageHeader";
import QueryErrorAlert from "../../../components/QueryErrorAlert";
import RefreshButton from "../../../components/RefreshButton";
import ResultState from "../../../components/ResultState";
import SectionLabel from "../../../components/SectionLabel";
import Spinner from "../../../components/Spinner";
import StatCard from "../../../components/StatCard";
import { decodeHTML } from "../../../utils/decode-html";
import { formatDateTime, formatPeso } from "../../../utils/dynaCam";
import PayoutPaidDialog from "../Payouts/components/PayoutPaidDialog";
import PayoutStatus from "../Payouts/components/PayoutStatus";
import { monthText } from "../Payouts/hooks";
import RemovePayoutDialog from "./components/RemovePayoutDialog";
import { usePayoutDetail } from "./hooks";

const card = {
  background: "var(--color-surface)",
  border: "1px solid var(--color-line)",
  borderRadius: "var(--radius-card)",
};

/** One row of the breakdown: label on the left, amount on the right. */
const Row = ({ label, hint, value, strong, divider }) => (
  <div
    className="flex items-baseline justify-between gap-4 py-2.5"
    style={divider ? { borderTop: "1px solid var(--color-line)", marginTop: 4 } : undefined}
  >
    <div className="min-w-0">
      <div style={{ fontSize: 13.5, color: "var(--color-text-dark)", fontWeight: strong ? 600 : 400 }}>{label}</div>
      {hint && <div style={{ fontSize: 12, color: "var(--color-text-muted)" }}>{hint}</div>}
    </div>
    <span
      className="font-mono shrink-0"
      style={{ fontSize: strong ? 15 : 13.5, color: "var(--color-text-dark)", fontWeight: strong ? 600 : 400 }}
    >
      {value}
    </span>
  </div>
);

/** PLAN-015 phase B: one company's payout statement for a month. */
const PayoutDetailPage = () => {
  const {
    statement,
    isLoading,
    isFetching,
    error,
    notFound,
    refetch,
    signedPeso,
    payoutColumns,
    lineColumns,
    paidOpen,
    handlePaid,
    handlePaidClose,
    removing,
    handleRemoveClose,
    handleRecalculate,
    isRecalculating,
    handleDownload,
    isDownloading,
  } = usePayoutDetail();

  const back = (
    <Link
      to="/backoffice/payouts"
      className="inline-flex items-center gap-1.5 hover:underline"
      style={{ fontSize: 13, color: "var(--color-link)" }}
    >
      <ArrowLeft className="w-4 h-4" />
      Payouts
    </Link>
  );

  if (isLoading) return <Spinner className="py-24" tip="Loading the statement…" />;
  if (notFound) {
    return (
      <div className="p-4 sm:p-8 space-y-4">
        {back}
        <ResultState status="404" title="Statement not found" description="It may have been removed." />
      </div>
    );
  }
  if (error || !statement) {
    return (
      <div className="p-4 sm:p-8 space-y-4">
        {back}
        <QueryErrorAlert error={error} title="Couldn't load the statement" onRetry={refetch} />
      </div>
    );
  }

  const s = statement;
  const net = s.grossAmount - s.refundAmount;

  return (
    <div className="p-4 sm:p-8 space-y-5">
      {back}
      <PageHeader
        title={`${decodeHTML(s.company?.name)} · ${monthText(s.month)}`}
        subtitle={
          <span>
            <span className="font-mono">{s.statementCode}</span> · made {formatDateTime(s.madeAt)} ·{" "}
            <Link
              to={`/backoffice/companies/${s.company?.companyId}`}
              className="hover:underline"
              style={{ color: "var(--color-link)" }}
            >
              Company
            </Link>
          </span>
        }
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <RefreshButton onRefresh={refetch} isFetching={isFetching} />
            {s.canRecalculate && (
              <Button variant="outline" onClick={handleRecalculate} disabled={isRecalculating}>
                {isRecalculating ? <Loader2 className="animate-spin" /> : <RotateCcw />}
                Recalculate
              </Button>
            )}
            {s.canPay && (
              <Button onClick={handlePaid}>
                <Banknote />
                Paid
              </Button>
            )}
          </div>
        }
      />

      {s.lateArrivals?.count > 0 && (
        <Alert>
          <CircleAlert />
          <AlertTitle>
            {s.lateArrivals.count} payment{s.lateArrivals.count === 1 ? "" : "s"} dated {monthText(s.month)} came in
            after this statement was made ({formatPeso(s.lateArrivals.amount)})
          </AlertTitle>
          <AlertDescription>
            {s.canRecalculate
              ? "Recalculate to add them here, or leave them for next month's statement."
              : "They'll be on the company's next statement."}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <StatCard title="Net due" value={formatPeso(Math.max(0, s.netDue))} change={monthText(s.month)} />
        <StatCard title="Paid" value={formatPeso(s.paidAmount)} change="recorded" />
        <StatCard title="Balance" value={formatPeso(s.balance)} change={<PayoutStatus status={s.status} />} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="p-6" style={card}>
          <SectionLabel>What DGSports owes</SectionLabel>
          <Row label="Collected" hint="its players' online payments" value={formatPeso(s.grossAmount)} />
          <Row label="Refunds" hint="refunded this month" value={signedPeso(-s.refundAmount)} />
          <Row
            label={`DGSports' commission (${s.commissionPercent}%)`}
            hint={net < 0 ? "given back with the refunds" : "of what's left after refunds"}
            value={signedPeso(-s.commissionAmount)}
          />
          {s.carriedAmount !== 0 && (
            <Row label="Carried from last statement" hint="refunds above what was collected" value={signedPeso(s.carriedAmount)} />
          )}
          <Row label="Net due" value={signedPeso(s.netDue)} strong divider />
          {s.netDue < 0 && (
            <p className="m-0 mt-1" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
              Nothing to send. The {formatPeso(-s.netDue)} is taken off the company&apos;s next statement.
            </p>
          )}
          <Row label="Paid" value={formatPeso(s.paidAmount)} />
          <Row label="Balance" value={formatPeso(s.balance)} strong />
        </div>

        <div className="p-6" style={card}>
          <SectionLabel>Payouts sent</SectionLabel>
          {s.payouts.length === 0 ? (
            <p className="m-0" style={{ fontSize: 13.5, color: "var(--color-text-muted)" }}>
              {s.canPay ? "Nothing recorded yet. Send the money, then record it with Paid." : "Nothing to send."}
            </p>
          ) : (
            <DataTable dataSource={s.payouts} columns={payoutColumns} rowKey="payoutPaymentId" scroll={{ x: 640 }} />
          )}
        </div>
      </div>

      <div className="overflow-hidden" style={card}>
        <div
          className="flex items-center justify-between gap-3 flex-wrap px-4.5 py-3.5"
          style={{ borderBottom: "1px solid var(--color-line)" }}
        >
          <div>
            <div style={{ fontSize: 14, fontWeight: 600, color: "var(--color-text-dark)" }}>Payments and refunds</div>
            <div style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
              {s.lines.length} counted on this statement
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={handleDownload} disabled={isDownloading || s.lines.length === 0}>
            {isDownloading ? <Loader2 className="animate-spin" /> : <Download />}
            CSV
          </Button>
        </div>
        <DataTable
          dataSource={s.lines}
          columns={lineColumns}
          rowKey={(l) => `${l.kind}-${l.paymentId}`}
          emptyText="Nothing counted — only a balance carried from an earlier statement"
          scroll={{ x: 560 }}
        />
      </div>

      <PayoutPaidDialog
        key={`${s.payoutStatementId}-${s.balance}`}
        open={paidOpen}
        statement={s}
        onClose={handlePaidClose}
        onSuccess={handlePaidClose}
      />
      <RemovePayoutDialog
        open={!!removing}
        statement={s}
        payout={removing}
        onClose={handleRemoveClose}
        onSuccess={handleRemoveClose}
      />
    </div>
  );
};

export default PayoutDetailPage;
