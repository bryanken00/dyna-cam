/**
 * PLAN-009: the top of each player-app section — the brand blue, drawn as a
 * pickleball court seen from above (baselines, kitchen lines, the centre line,
 * the net), with the lime ball rolling in once. The title is set in the
 * brand's display face; `children` carries the one or two live facts for the
 * page (BandFact) or its main action.
 *
 * Brand colours are constant across light and dark: the band is always blue.
 */

const W = 440;
const H = 200;
const KITCHEN = 70;

const Court = () => (
  <svg
    aria-hidden="true"
    className="absolute inset-y-0 right-0 h-full w-auto"
    viewBox={`-20 -20 ${W + 40} ${H + 40}`}
    preserveAspectRatio="xMaxYMid meet"
  >
    <rect x="0" y="0" width={W} height={H} style={{ fill: "var(--color-brand-court-deep)" }} />
    <rect x={W / 2 - KITCHEN} y="0" width={KITCHEN * 2} height={H} style={{ fill: "var(--color-brand-court-light)", opacity: 0.35 }} />
    <g style={{ stroke: "var(--color-brand-on-court)", strokeWidth: 2.5, fill: "none", opacity: 0.55 }}>
      <rect x="0" y="0" width={W} height={H} />
      <line x1={W / 2 - KITCHEN} y1="0" x2={W / 2 - KITCHEN} y2={H} />
      <line x1={W / 2 + KITCHEN} y1="0" x2={W / 2 + KITCHEN} y2={H} />
      <line x1="0" y1={H / 2} x2={W / 2 - KITCHEN} y2={H / 2} />
      <line x1={W / 2 + KITCHEN} y1={H / 2} x2={W} y2={H / 2} />
    </g>
    <line x1={W / 2} y1="-12" x2={W / 2} y2={H + 12} style={{ stroke: "var(--color-brand-on-court)", strokeWidth: 4, opacity: 0.8 }} />
    <circle className="court-ball" cx={W / 2 + KITCHEN + 34} cy={58} r="9" style={{ fill: "var(--color-brand-ball)" }} />
  </svg>
);

/** One live fact on the band: a lime dot and a short line ("3 sessions tonight"). */
export const BandFact = ({ children }) => (
  <span
    className="inline-flex items-center gap-2 px-3 h-8 rounded-full"
    style={{ background: "var(--color-brand-court-raised)", fontSize: 13, fontWeight: 500, color: "var(--color-brand-on-court)" }}
  >
    <span className="inline-block size-2 rounded-full" style={{ background: "var(--color-brand-ball)" }} />
    {children}
  </span>
);

const CourtBand = ({ title, lead, children }) => (
  <section
    className="relative overflow-hidden"
    style={{ background: "var(--color-brand-court)", color: "var(--color-brand-on-court)", borderRadius: "var(--radius-card)" }}
  >
    {/* The court sits on the right; on phones it fades behind the words */}
    <div className="absolute inset-0 opacity-35 sm:opacity-100">
      <Court />
    </div>
    <div
      className="absolute inset-0 hidden sm:block"
      style={{ background: "linear-gradient(90deg, var(--color-brand-court) 45%, transparent 75%)" }}
    />
    <div className="relative px-5 py-6 sm:px-7 sm:py-8 max-w-xl space-y-3">
      <h1
        className="m-0"
        style={{ fontFamily: "var(--font-display)", fontSize: "clamp(28px, 4vw, 38px)", fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.1 }}
      >
        {title}
      </h1>
      {lead && (
        <p className="m-0" style={{ fontSize: 14.5, lineHeight: 1.5, opacity: 0.85 }}>
          {lead}
        </p>
      )}
      {children && <div className="flex flex-wrap items-center gap-2 pt-1">{children}</div>}
    </div>
  </section>
);

export default CourtBand;
