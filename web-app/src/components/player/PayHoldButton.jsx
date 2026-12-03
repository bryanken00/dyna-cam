import { useEffect, useState } from "react";
import dayjs from "dayjs";
import { CreditCard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPeso, manilaNowDayjs } from "../../utils/dynaCam";

/** Seconds from Manila "now" to an API timestamp (Manila wall-clock, no zone). */
const secondsLeft = (at) => Math.max(0, dayjs(at).diff(manilaNowDayjs(), "second"));

/** 754 → "12:34 left", 4000 → "1 h 06 min left". */
const leftText = (seconds) => {
  if (seconds <= 0) return "Time's up";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, "0")} min left`;
  return `${m}:${String(s).padStart(2, "0")} left`;
};

/**
 * CR-057: "Pay ₱X by h:mm" with a countdown, for a booking waiting for payment.
 * `pay` = the API's `{ total, payBy, bookings }`. The countdown ticks here (it's the
 * component's own display state); at zero the button turns off and `onExpired` runs
 * once so the page can refresh.
 */
const PayHoldButton = ({ pay, onPay, isPaying, onExpired, className = "" }) => {
  // A tick a second re-renders; the time left is worked out from the clock each render
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setTick((n) => n + 1);
      if (secondsLeft(pay.payBy) <= 0) {
        clearInterval(timer);
        onExpired?.();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [pay.payBy, onExpired]);

  const seconds = secondsLeft(pay.payBy);
  const over = seconds <= 0;
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 ${className}`}>
      <Button className="h-11" onClick={onPay} disabled={isPaying || over}>
        {isPaying ? <Loader2 className="animate-spin" /> : <CreditCard />}
        Pay {formatPeso(pay.total)} by {dayjs(pay.payBy).format("h:mm A")}
      </Button>
      <span
        className="font-mono tabular-nums"
        role="timer"
        aria-live="off"
        // Readable on white (amber text isn't); red for the last two minutes
        style={{
          fontSize: 13,
          fontWeight: 600,
          color: seconds <= 120 ? "var(--color-error)" : "var(--color-text-secondary)",
        }}
      >
        {leftText(seconds)}
      </span>
      {pay.bookings > 1 ? (
        <span className="basis-full" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
          Pays all {pay.bookings} games booked together
        </span>
      ) : null}
    </div>
  );
};

export default PayHoldButton;
