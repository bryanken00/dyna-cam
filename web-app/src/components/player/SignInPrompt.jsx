import { Link } from "react-router";
import { ArrowRight, CalendarPlus, PlayCircle, ShieldCheck, Trophy } from "lucide-react";

import CourtBand from "../CourtBand";
import GoogleSignInButton from "./GoogleSignInButton";

/** What signing in gives a player — shown under the band. */
const PERKS = [
  {
    icon: CalendarPlus,
    title: "Book a court",
    text: "Pick your hours at any venue near you, pay online or at the desk.",
  },
  {
    icon: PlayCircle,
    title: "Your game videos",
    text: "Every game on a camera court is recorded and sent to your Google Drive.",
  },
  {
    icon: Trophy,
    title: "Open Play & tournaments",
    text: "Join sessions at your level, sign up for brackets, follow your clubs.",
  },
];

const Perk = ({ icon: Icon, title, text }) => (
  <li
    className="p-4 flex gap-3 sm:flex-col sm:gap-3"
    style={{ background: "var(--color-surface)", border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)" }}
  >
    <span
      className="inline-flex items-center justify-center shrink-0 size-10 rounded-xl"
      style={{ background: "var(--color-surface-sunken)", border: "1px solid var(--color-line)", color: "var(--color-link)" }}
    >
      <Icon className="size-5" strokeWidth={1.8} />
    </span>
    <span className="min-w-0">
      <span className="block" style={{ fontSize: 14.5, fontWeight: 600, color: "var(--color-text-dark)" }}>
        {title}
      </span>
      <span className="block mt-0.5" style={{ fontSize: 13, lineHeight: 1.5, color: "var(--color-text-secondary)" }}>
        {text}
      </span>
    </span>
  </li>
);

/**
 * PLAN-009: a "You" tab for a signed-out visitor — the court band with Sign in
 * with Google, what signing in gives them, and a way to look around first.
 * `returnPath` is where Google sends them back to (one of the API's return roots).
 */
const SignInPrompt = ({ title, lead, returnPath }) => (
  <div className="space-y-5">
    <CourtBand title={title} lead={lead}>
      <GoogleSignInButton returnPath={returnPath} className="h-11 px-5" />
    </CourtBand>

    <ul className="m-0 p-0 list-none grid grid-cols-1 gap-3 sm:grid-cols-3">
      {PERKS.map((perk) => (
        <Perk key={perk.title} {...perk} />
      ))}
    </ul>

    <div className="flex flex-col-reverse items-center gap-3 pt-1 sm:flex-row sm:justify-between">
      <span className="inline-flex items-center gap-1.5" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
        <ShieldCheck className="size-4 shrink-0" />
        We only use your Google name, email and photo.
      </span>
      <Link
        to="/book"
        className="inline-flex items-center gap-1.5"
        style={{ fontSize: 13.5, fontWeight: 500, color: "var(--color-link)", textDecoration: "none" }}
      >
        Browse courts first
        <ArrowRight className="size-4" />
      </Link>
    </div>
  </div>
);

export default SignInPrompt;
