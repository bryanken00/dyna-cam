import { useCallback, useMemo, useState } from "react";
import dayjs from "dayjs";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Banknote, Eye } from "lucide-react";

import { Button } from "@/components/ui/button";

import RowActions from "../../../components/RowActions";
import PayoutStatus from "./components/PayoutStatus";
import { confirm } from "../../../store/confirmStore";
import { useGetCompanies } from "../../../services/requests/backoffice/companies";
import { useGetPayouts, useMakePayouts } from "../../../services/requests/backoffice/payouts";
import { decodeHTML } from "../../../utils/decode-html";
import { formatPeso } from "../../../utils/dynaCam";

const money = (value, { strong } = {}) => (
  <span
    className="font-mono"
    style={{ fontSize: 13, color: "var(--color-text-dark)", fontWeight: strong ? 600 : 400 }}
  >
    {formatPeso(value)}
  </span>
);

export const monthText = (month) => (month ? dayjs(`${month}-01`).format("MMMM YYYY") : "");

/**
 * PLAN-015 phase B: the back office's Payouts page — each company's monthly statement of
 * what DGSports owes it for the online payments it collected, with Paid per row (a
 * transfer sent outside the system, which can be less than the balance).
 */
export const usePayoutsPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 });
  // Opens on last month; a company's page links here with ?companyId= (every month)
  const [filters, setFilters] = useState(() => {
    const companyId = searchParams.get("companyId") || "";
    return {
      month: companyId ? "" : dayjs().subtract(1, "month").format("YYYY-MM"),
      companyId,
      status: "",
    };
  });
  const [paying, setPaying] = useState(null);

  const { data, isLoading, isFetching, error, refetch } = useGetPayouts({
    page: pagination.current,
    pageSize: pagination.pageSize,
    month: filters.month,
    companyId: filters.companyId,
    status: filters.status,
  });
  const { data: companiesData } = useGetCompanies({ page: 1, pageSize: 100 });
  const makeMutation = useMakePayouts();

  const setFilter = useCallback((key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPagination((prev) => ({ ...prev, current: 1 }));
  }, []);
  const handleTableChange = useCallback((next) => {
    setPagination({ current: next.current, pageSize: next.pageSize });
  }, []);
  const handleClearFilters = useCallback(() => {
    setFilters({ month: "", companyId: "", status: "" });
    setPagination((prev) => ({ ...prev, current: 1 }));
  }, []);

  const lastMonth = dayjs().subtract(1, "month").format("YYYY-MM");
  const handleMake = useCallback(async () => {
    const ok = await confirm({
      title: "Make statements now",
      description: `Make ${monthText(lastMonth)}'s statement for every company with online payments or refunds DGSports hasn't counted yet. A company that already has one keeps it. (The system does this itself on the 2nd.)`,
      confirmText: "Make statements",
      cancelText: "Cancel",
    });
    if (!ok) return;
    makeMutation.mutate(
      { month: lastMonth },
      {
        onSuccess: () => setFilter("month", lastMonth),
      },
    );
  }, [lastMonth, makeMutation, setFilter]);

  const handlePaid = useCallback((record) => setPaying(record), []);
  const handlePaidClose = useCallback(() => setPaying(null), []);

  const getActionItems = useCallback(
    (record) => [
      {
        key: "open",
        label: "Open statement",
        icon: <Eye className="w-4 h-4" />,
        onClick: () => navigate(`/backoffice/payouts/${record.payoutStatementId}`),
      },
      ...(record.balance > 0
        ? [{ key: "paid", label: "Paid…", icon: <Banknote className="w-4 h-4" />, onClick: () => handlePaid(record) }]
        : []),
    ],
    [navigate, handlePaid],
  );

  const columns = useMemo(
    () => [
      {
        title: "Company",
        key: "company",
        render: (_, record) => (
          <Link
            to={`/backoffice/payouts/${record.payoutStatementId}`}
            className="min-w-0 block hover:underline"
            style={{ textDecoration: "none" }}
          >
            <div className="truncate" style={{ fontSize: 14, fontWeight: 500, color: "var(--color-text-dark)" }}>
              {decodeHTML(record.company?.name)}
            </div>
            <div className="truncate font-mono" style={{ fontSize: 12, color: "var(--color-text-muted)" }}>
              {record.statementCode}
            </div>
          </Link>
        ),
      },
      {
        title: "Month",
        key: "month",
        width: 140,
        render: (_, r) => <span style={{ fontSize: 13.5 }}>{monthText(r.month)}</span>,
      },
      { title: "Net due", key: "netDue", width: 130, align: "right", render: (_, r) => money(Math.max(0, r.netDue)) },
      { title: "Paid", key: "paid", width: 120, align: "right", render: (_, r) => money(r.paidAmount) },
      {
        title: "Balance",
        key: "balance",
        width: 130,
        align: "right",
        render: (_, r) => money(r.balance, { strong: r.balance > 0 }),
      },
      { title: "Status", key: "status", width: 130, render: (_, r) => <PayoutStatus status={r.status} /> },
      {
        title: "",
        key: "actions",
        width: 150,
        align: "right",
        render: (_, record) => (
          <div className="flex items-center justify-end gap-1.5">
            {record.balance > 0 && (
              <Button size="sm" variant="outline" onClick={() => handlePaid(record)}>
                <Banknote />
                Paid
              </Button>
            )}
            <RowActions items={getActionItems(record)} />
          </div>
        ),
      },
    ],
    [getActionItems, handlePaid],
  );

  // apiData = { success, message, data: { statements, totals, latestMonth, pagination } }
  return {
    data: data?.data?.statements || [],
    totals: data?.data?.totals || { netDue: 0, paid: 0, balance: 0 },
    pagination: { ...pagination, total: data?.data?.pagination?.total || 0 },
    companies: companiesData?.data?.companies || [],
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
    isMaking: makeMutation.isPending,
    paying,
    handlePaidClose,
    lastMonth,
  };
};
