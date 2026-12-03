import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Bell, CheckCheck } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { usePlayerSignedIn } from "../../store/playerStore";
import { useGetNotifications, useReadNotifications } from "../../services/requests/public/notifications";
import { manilaNowDayjs } from "../../utils/dynaCam";
import { decodeHTML } from "../../utils/decode-html";

/** "just now" · "5 min ago" · "3 h ago" · "Nov 27" */
const ago = (at) => {
  // BUG-036: API times are Manila time — measure from Manila's "now"
  const minutes = manilaNowDayjs().diff(dayjs(at), "minute");
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return dayjs(at).format("MMM D");
};

/**
 * PLAN-009: the player's notifications — a bell with the unread count; open it
 * for the latest (a join request to confirm, a spot confirmed or declined, a
 * session cancelled). Opening one marks it read and goes to its page. When new
 * ones arrive, the spots and hosted sessions they're about are fetched again.
 */
const NotificationBell = () => {
  const signedIn = usePlayerSignedIn();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const { data } = useGetNotifications();
  const read = useReadNotifications();
  const list = data?.data?.notifications || [];
  const unread = data?.data?.unread || 0;

  // Something new: the pages it's about are out of date
  const lastUnread = useRef(unread);
  useEffect(() => {
    if (unread > lastUnread.current) {
      queryClient.invalidateQueries({ queryKey: ["player", "playSpots"] });
      queryClient.invalidateQueries({ queryKey: ["player", "hosted"] });
      queryClient.invalidateQueries({ queryKey: ["openPlay"] });
    }
    lastUnread.current = unread;
  }, [unread, queryClient]);

  if (!signedIn) return null;

  const handleOpenItem = (n) => {
    if (!n.read) read.mutate([n.id]);
    setOpen(false);
    if (n.link) navigate(n.link);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="icon-btn relative size-11 shrink-0"
          aria-label={unread ? `Notifications, ${unread} new` : "Notifications"}
        >
          <Bell className="w-4.5 h-4.5" />
          {unread > 0 && (
            <span
              className="absolute -top-0.5 -right-0.5 min-w-4.5 h-4.5 px-1 rounded-full inline-flex items-center justify-center"
              style={{ background: "var(--color-error)", color: "var(--color-surface)", fontSize: 10.5, fontWeight: 700, lineHeight: 1 }}
            >
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between gap-2 px-4 py-3" style={{ borderBottom: "1px solid var(--color-line)" }}>
          <span style={{ fontSize: 14.5, fontWeight: 600, color: "var(--color-text-dark)" }}>Notifications</span>
          {unread > 0 && (
            <button
              type="button"
              onClick={() => read.mutate(undefined)}
              className="inline-flex items-center gap-1.5 cursor-pointer hover:underline"
              style={{ fontSize: 12.5, fontWeight: 500, color: "var(--color-link)" }}
            >
              <CheckCheck className="size-3.5" />
              Mark all read
            </button>
          )}
        </div>
        {list.length === 0 ? (
          <p className="m-0 px-4 py-8 text-center" style={{ fontSize: 13.5, color: "var(--color-text-muted)" }}>
            Nothing yet. When someone asks to join your session, or a host answers you, it shows here.
          </p>
        ) : (
          <ul className="m-0 p-0 list-none max-h-[min(26rem,70vh)] overflow-y-auto">
            {list.map((n) => (
              <li key={n.id} style={{ borderBottom: "1px solid var(--color-line)" }}>
                <button
                  type="button"
                  onClick={() => handleOpenItem(n)}
                  className="w-full text-left px-4 py-3 flex gap-3 cursor-pointer hover:bg-(--color-surface-sunken) transition-colors"
                >
                  <span
                    className="mt-1.5 size-2 shrink-0 rounded-full"
                    style={{ background: n.read ? "transparent" : "var(--color-link)" }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block" style={{ fontSize: 13.5, fontWeight: n.read ? 400 : 600, color: "var(--color-text-dark)" }}>
                      {decodeHTML(n.title)}
                    </span>
                    {n.body && (
                      <span className="block" style={{ fontSize: 12.5, color: "var(--color-text-secondary)" }}>
                        {decodeHTML(n.body)}
                      </span>
                    )}
                    <span className="block mt-0.5" style={{ fontSize: 11.5, color: "var(--color-text-muted)" }}>
                      {ago(n.at)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
};

export default NotificationBell;
