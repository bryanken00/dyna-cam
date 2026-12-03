import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import dayjs from "dayjs";
import { toast } from "sonner";

import { usePlayerSignedIn } from "../../../store/playerStore";
import { apiErrorMessage } from "../../../utils/apiError";
import { decodeHTML } from "../../../utils/decode-html";
import { formatTimeRange } from "../../../utils/dynaCam";
import { MAX_HOSTED_PLAYERS, hostedFeeProblem } from "../../../utils/openPlay";
import { NOT_SAID } from "../../../utils/venueFacts";
import { useGetHostableBookings, useHostSession } from "../../../services/requests/public/openPlay";
import { useProfileRedirect } from "../../../services/requests/public/player";
import { usePageTitle } from "../../../hooks/usePageTitle";

export const MAX_PER_COURT = 8;

/**
 * `/open-play/host` (PLAN-009): a player hosts Open Play on their own booking —
 * a confirmed, paid booking of at least 3 hours. Bookings at one venue with the
 * same hours go together (one session on several courts). The fee, if any, is
 * paid to the host at the court; the app never charges it.
 */
export const useHostOpenPlayHooks = () => {
  const navigate = useNavigate();
  usePageTitle("Host Open Play");
  const signedIn = usePlayerSignedIn();
  const profileRedirect = useProfileRedirect("/open-play/host");
  const { data, isLoading, error } = useGetHostableBookings();
  const host = useHostSession();
  const [picked, setPicked] = useState([]);
  const [form, setForm] = useState({ title: "", description: "", minLevel: NOT_SAID, maxLevel: NOT_SAID, capacity: "8", fee: "" });
  const [formError, setFormError] = useState("");

  const bookings = useMemo(
    () =>
      (data?.data?.bookings || []).map((b) => ({
        ...b,
        venueName: decodeHTML(b.venueName),
        courtName: decodeHTML(b.courtName),
        day: dayjs(b.startAt).format("ddd, MMM D"),
        time: formatTimeRange(b.startAt, b.endAt),
        hours: b.minutes / 60,
      })),
    [data],
  );
  const pickedBookings = bookings.filter((b) => picked.includes(b.key));
  const group = pickedBookings[0]?.group || null;
  const maxPlayers = Math.min(MAX_HOSTED_PLAYERS, Math.max(1, pickedBookings.length) * MAX_PER_COURT);

  const handlePick = useCallback(
    (b) => {
      setFormError("");
      setPicked((current) => {
        if (current.includes(b.key)) return current.filter((k) => k !== b.key);
        // Another venue or other hours: start over with this one
        const same = current.filter((k) => bookings.find((x) => x.key === k)?.group === b.group);
        return [...same, b.key];
      });
      setForm((f) => (f.title ? f : { ...f, title: `Open Play at ${b.venueName}` }));
    },
    [bookings],
  );

  const handleField = useCallback((name, value) => setForm((f) => ({ ...f, [name]: value })), []);

  const handleSubmit = useCallback(
    (e) => {
      e.preventDefault();
      setFormError("");
      const capacity = Number(form.capacity);
      const fee = form.fee.trim() === "" ? 0 : Number(form.fee);
      if (!picked.length) return setFormError("Pick the booking you'll host on.");
      if (!form.title.trim()) return setFormError("Give the session a name.");
      if (!Number.isInteger(capacity) || capacity < 4 || capacity > maxPlayers) {
        return setFormError(`Players: between 4 and ${maxPlayers} for ${pickedBookings.length === 1 ? "one court" : `${pickedBookings.length} courts`}.`);
      }
      if (hostedFeeProblem(fee)) return setFormError(hostedFeeProblem(fee));
      return host.mutate(
        {
          bookingKeys: picked,
          title: form.title.trim(),
          description: form.description.trim(),
          minLevel: form.minLevel === NOT_SAID ? "" : form.minLevel,
          maxLevel: form.maxLevel === NOT_SAID ? "" : form.maxLevel,
          capacity,
          pricePerHead: fee,
        },
        {
          onSuccess: (res) => {
            toast.success("You're hosting Open Play — share the link");
            navigate(`/open-play/${res.data.playToken}`);
          },
          onError: (err) => setFormError(apiErrorMessage(err) || "Couldn't save — please try again."),
        },
      );
    },
    [form, picked, pickedBookings.length, maxPlayers, host, navigate],
  );

  return {
    signedIn,
    profileRedirect,
    minHours: data?.data?.minHours || 3,
    bookings,
    picked,
    group,
    handlePick,
    form,
    handleField,
    maxPlayers,
    handleSubmit,
    isSaving: host.isPending,
    formError,
    isLoading: signedIn && isLoading,
    loadError: error,
  };
};
