import PickChip from "./PickChip";
import SectionLabel from "./SectionLabel";

/**
 * PLAN-012: the payment methods a TLPE venue offers (GCash, Maya, card…), picked on our
 * page before the player goes to TLPE's checkout. Renders nothing when `methods` is
 * empty — a Xendit venue's own checkout page offers them instead.
 * Props: `{ methods: [{ code, label, image }], value, onChange, disabled, className }`.
 */
const PaymentMethodPicker = ({ methods, value, onChange, disabled = false, className = "mt-4" }) => {
  if (!methods?.length) return null;
  return (
    <div className={className}>
      <SectionLabel>How you&apos;ll pay</SectionLabel>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Payment method">
        {methods.map((m) => (
          <PickChip
            key={m.code}
            selected={value === m.code}
            disabled={disabled}
            onClick={() => onChange(m.code)}
            label={m.label}
            className="inline-flex items-center gap-2 px-3 h-10"
          >
            {m.image && <img src={m.image} alt="" className="h-5 w-auto max-w-12 object-contain" />}
            <span style={{ fontSize: 14, fontWeight: 500 }}>{m.label}</span>
          </PickChip>
        ))}
      </div>
      {!value && (
        <p className="m-0 mt-2" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
          Choose how you&apos;ll pay to continue.
        </p>
      )}
    </div>
  );
};

export default PaymentMethodPicker;
