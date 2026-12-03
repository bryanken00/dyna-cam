import { Check } from "lucide-react";

/**
 * PLAN-003: a pickable chip on the player's booking pages — a date, a length,
 * a start time or a way to pay. Selected = darker border on the sunken surface.
 *
 * CR-057: `strong` (the hours on Book) — selected is the primary fill with a check
 * mark, easy to tell from a free hour in bright light. Its children read their colour
 * from the chip (`currentColor`) so they stay readable on the fill.
 */
const PickChip = ({
  selected,
  disabled,
  onClick,
  children,
  label,
  strong = false,
  tick = true,
  className = "",
}) => {
  const filled = strong && selected;
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`relative shrink-0 transition-colors disabled:cursor-not-allowed ${className}`}
      style={{
        borderRadius: 10,
        border: `${filled ? 2 : 1}px solid ${
          filled ? "var(--color-btn-bg)" : selected ? "var(--color-text-dark)" : "var(--color-line)"
        }`,
        background: filled
          ? "var(--color-btn-bg)"
          : selected
            ? "var(--color-surface-sunken)"
            : "var(--color-surface)",
        color: filled
          ? "var(--color-btn-text)"
          : disabled
            ? "var(--color-text-muted)"
            : "var(--color-text-dark)",
        opacity: disabled ? 0.55 : 1,
      }}
    >
      {filled && tick ? (
        <Check
          aria-hidden
          className="absolute top-1 right-1 size-3.5"
          strokeWidth={3}
        />
      ) : null}
      {children}
    </button>
  );
};

export default PickChip;
