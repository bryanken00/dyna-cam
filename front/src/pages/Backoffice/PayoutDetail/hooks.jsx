import { useCallback, useMemo, useState } from "react";
import { useParams } from "react-router";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";

import { confirm } from "../../../store/confirmStore";
import { downloadPayoutLinesApi } from "../../../services/api/backoffice/payouts";
import { useGetPayout, useRecalculatePayout } from "../../../services/requests/backoffice/payouts";
import { decodeHTML } from "../../../utils/decode-html";
import { formatDate, formatDateTime, formatPeso } from "../../../utils/dynaCam";

const mono = (text, { color = "var(--color-text-dark)", strong } = {}) => (
  <span className="font-mono" style={{ fontSize: 13, color, fontWeight: strong ? 600 : 400 }}>
    {text}
  </span>
);
const muted = (text) => <span style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>{text}</span>;

/** A signed amount: refunds and carried balances show as −₱x. */
const signedPeso = (amount) => (amount < 0 ? `−${formatPeso(-amount)}` : formatPeso(amount));

/**
 * PLAN-015 phase B: one payout statement — the breakdown (collected, refunds, commission,
 * carried, net due, paid, balance), the payouts recorded (Remove with a reason), the
 * payments and refunds it counted (CSV), Paid and Recalculate.
 */
export const usePayoutDetail = () => {
  const { payoutStatementId } = useParams();
  const { data, isLoading, isFetching, error, refetch } = useGetPayout(payoutStatementId);
  const statement = data?.data?.statement || null;
  const recalculateMutation = useRecalculatePayout();

  const [paidOpen, setPaidOpen] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [isDownloading, setIsDownloading] = useState(false);

  const handlePaid = useCallback(() => setPaidOpen(true), []);
  const handlePaidClose = useCallback(() => setPaidOpen(false), []);
  const handleRemove = useCallback((payout) => setRemoving(payout), []);
  const handleRemoveClose = useCallback(() => setRemoving(null), []);

  const handleRecalculate = useCallback(async () => {
    if (!statement) return;
    const ok = await confirm({
      title: "Recalculate this statement",
      description:
        "Count its month's payments and refunds again, with the company's commission as it is now. Payments that arrived after it was made are added.",
      confirmText: "Recalculate",
      cancelText: "Cancel",
    });
    if (ok) recalculateMutation.mutate(statement.payoutStatementId);
  }, [statement, recalculateMutation]);

  const handleDownload = useCallback(async () => {
    if (!statement) return;
    setIsDownloading(true);
    try {
      const response = await downloadPayoutLinesApi(statement.payoutStatementId);
      const url = URL.createObjectURL(new Blob([response.data], { type: "text/csv" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `payout-${statement.statementCode}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err.response?.status === 404 ? "This statement is gone" : "Couldn't download the lines");
    } finally {
      setIsDownloading(false);
    }
  }, [statement]);

  const payoutColumns = useMemo(
    () => [
      {
        title: "Sent",
        key: "paidOn",
        width: 130,
        render: (_, p) => (
          <span style={{ fontSize: 13.5, textDecoration: p.status === "Deleted" ? "line-through" : "none" }}>
            {formatDate(p.paidOn)}
          </span>
        ),
      },
      {
        title: "Amount",
        key: "amount",
        width: 130,
        align: "right",
        render: (_, p) =>
          mono(formatPeso(p.amount), { color: p.status === "Deleted" ? "var(--color-text-muted)" : undefined }),
      },
      {
        title: "How",
        key: "method",
        render: (_, p) => (
          <div className="min-w-0">
            <div style={{ fontSize: 13.5 }}>
              {decodeHTML(p.method)}
              {p.reference ? ` · ${decodeHTML(p.reference)}` : ""}
            </div>
            {p.note && muted(decodeHTML(p.note))}
            {p.status === "Deleted" && (
              <div style={{ fontSize: 12.5, color: "var(--color-error)" }}>
                Removed {formatDateTime(p.removedAt)}
                {p.removedBy ? ` by ${decodeHTML(p.removedBy)}` : ""}: {decodeHTML(p.removeReason)}
              </div>
            )}
          </div>
        ),
      },
      {
        title: "Recorded by",
        key: "recordedBy",
        width: 190,
        render: (_, p) => (
          <div>
            <div style={{ fontSize: 13 }}>{p.recordedBy ? decodeHTML(p.recordedBy) : "—"}</div>
            {muted(formatDateTime(p.recordedAt))}
          </div>
        ),
      },
      {
        title: "",
        key: "actions",
        width: 110,
        align: "right",
        render: (_, p) =>
          p.status === "Active" ? (
            <Button size="sm" variant="ghost" onClick={() => handleRemove(p)}>
              <Trash2 />
              Remove
            </Button>
          ) : null,
      },
    ],
    [handleRemove],
  );

  const lineColumns = useMemo(
    () => [
      { title: "Date", key: "at", width: 180, render: (_, l) => <span style={{ fontSize: 13 }}>{formatDateTime(l.at)}</span> },
      {
        title: "What",
        key: "for",
        render: (_, l) => (
          <div className="min-w-0">
            <div style={{ fontSize: 13.5 }}>{l.kind === "Refund" ? `Refund · ${l.for}` : l.for}</div>
            {muted(decodeHTML(l.venueName))}
          </div>
        ),
      },
      {
        title: "Amount",
        key: "amount",
        width: 130,
        align: "right",
        render: (_, l) => mono(signedPeso(l.amount), { color: l.amount < 0 ? "var(--color-error)" : undefined }),
      },
    ],
    [],
  );

  return {
    statement,
    isLoading,
    isFetching,
    error,
    notFound: error?.response?.status === 404,
    refetch,
    signedPeso,
    payoutColumns,
    lineColumns,
    paidOpen,
    handlePaid,
    handlePaidClose,
    removing,
    handleRemove,
    handleRemoveClose,
    handleRecalculate,
    isRecalculating: recalculateMutation.isPending,
    handleDownload,
    isDownloading,
  };
};
