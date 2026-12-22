/** PLAN-015: a payout statement's status — a dot and its label (tokens only). */
const LOOK = {
  Unpaid: { label: "Unpaid", color: "var(--color-error)" },
  PartlyPaid: { label: "Partly paid", color: "var(--color-warning)" },
  Paid: { label: "Paid", color: "var(--color-success)" },
  NothingDue: { label: "Nothing due", color: "var(--color-text-muted)" },
};

const PayoutStatus = ({ status }) => {
  const look = LOOK[status] || { label: status, color: "var(--color-text-muted)" };
  return (
    <span className="inline-flex items-center gap-2" style={{ fontSize: 13, color: "var(--color-text-secondary)" }}>
      <span style={{ width: 7, height: 7, borderRadius: "50%", background: look.color }} />
      {look.label}
    </span>
  );
};

export default PayoutStatus;
