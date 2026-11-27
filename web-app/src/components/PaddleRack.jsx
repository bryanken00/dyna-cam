/**
 * PLAN-009: an Open Play session's places, drawn as the paddle rack players
 * queue with at the court — a slot per place, filled for each one taken. A big
 * session shows its share of 20 slots. Nearly full turns the filled slots
 * orange; full, red.
 */
const MAX_SLOTS = 20;

const PaddleRack = ({ taken, capacity, size = "md" }) => {
  const slots = Math.min(capacity, MAX_SLOTS);
  const filled = capacity > MAX_SLOTS ? Math.round((taken / capacity) * MAX_SLOTS) : taken;
  const left = capacity - taken;
  const tone = left <= 0 ? "var(--color-error)" : left <= 2 ? "var(--color-warning)" : "var(--color-link)";
  const h = size === "sm" ? 14 : 20;
  return (
    <span className="inline-flex items-end gap-[3px]" role="img" aria-label={`${taken} of ${capacity} places taken`}>
      {Array.from({ length: slots }, (_, i) => (
        <span
          key={i}
          className="inline-block rounded-full"
          style={{
            width: size === "sm" ? 4 : 6,
            height: h,
            background: i < filled ? tone : "transparent",
            border: `1.5px solid ${i < filled ? tone : "var(--color-line)"}`,
          }}
        />
      ))}
    </span>
  );
};

export default PaddleRack;
