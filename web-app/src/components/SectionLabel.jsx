/**
 * PLAN-009: a section's title in the player app — sentence case, in the
 * brand's display face, so a page reads as a few clear parts rather than a
 * stack of micro-labels.
 */
const SectionLabel = ({ children, action }) => (
  <div className="flex items-baseline justify-between gap-3 mb-3">
    <h2
      className="m-0"
      style={{ fontFamily: "var(--font-display)", fontSize: 18, fontWeight: 600, letterSpacing: "-0.01em", color: "var(--color-text-dark)" }}
    >
      {children}
    </h2>
    {action}
  </div>
);

export default SectionLabel;
