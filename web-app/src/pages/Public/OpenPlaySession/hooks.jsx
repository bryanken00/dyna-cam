import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import dayjs from "dayjs";
import { toast } from "sonner";

import { useLeavingPage } from "../../../hooks/useLeavingPage";
import { confirm } from "../../../store/confirmStore";
import { usePlayerSignedIn } from "../../../store/playerStore";
import { copyText } from "../../../utils/clipboard";
import { apiErrorMessage } from "../../../utils/apiError";
import { decodeHTML } from "../../../utils/decode-html";
import { formatPeso, formatTimeRange } from "../../../utils/dynaCam";
import {
  MAX_HOSTED_PLAYERS,
  hostedFeeProblem,
  levelFits,
  levelRange,
  spotsText,
} from "../../../utils/openPlay";
import { NOT_SAID } from "../../../utils/venueFacts";
import { getImageUrl } from "../../../utils/upload";
import {
  useCancelHosted,
  useCancelPlaySpot,
  useConfirmHostedRequest,
  useDeclineHostedRequest,
  useGetHostedSession,
  useGetMyHosted,
  useGetMyPlayQueue,
  useGetMyPlaySpots,
  useGetOpenPlaySession,
  useJoinOpenPlay,
  usePayPlaySpot,
  useRemoveHostedPlayer,
  useUpdateHosted,
} from "../../../services/requests/public/openPlay";
import {
  useGetPlayerSports,
  useProfileRedirect,
} from "../../../services/requests/public/player";
import { usePageTitle } from "../../../hooks/usePageTitle";

/** An action's error in the player's words. */
const errorText = (err) =>
  apiErrorMessage(err) ||
  (err?.response
    ? "Something went wrong — please try again."
    : "Couldn't reach DGSports — check your connection.");

/**
 * `/open-play/:playToken` (PLAN-009 phase C): one session — when, where, who's
 * going — and the player's spot: join (free at once, paid through a checkout),
 * pay a held spot, or cancel. Back from the checkout (`?checkout=done`) the
 * spot's payment is checked once.
 */
export const useOpenPlaySessionHooks = () => {
  const { playToken } = useParams();
  const [params, setParams] = useSearchParams();
  const signedIn = usePlayerSignedIn();
  const returnPath = `/open-play/${playToken}`;
  const profileRedirect = useProfileRedirect(returnPath);
  const { data, isLoading, error, refetch, isFetching } =
    useGetOpenPlaySession(playToken);
  const { data: spotsData } = useGetMyPlaySpots("upcoming");
  const { data: sportsData } = useGetPlayerSports();
  const joinMutation = useJoinOpenPlay();
  const { leaving, leaveTo } = useLeavingPage(); // BUG-048
  const payMutation = usePayPlaySpot();
  const cancelMutation = useCancelPlaySpot();
  // BUG-036: back from a cancelled or declined checkout (?checkout=failed) — say so
  const [actionError, setActionError] = useState(() =>
    params.get("checkout") === "failed" ? "The payment didn't go through — nothing was charged." : "",
  );
  // PLAN-009: a session the viewer hosts on their own booking
  const { data: hostedData } = useGetMyHosted();
  const isHost = (hostedData?.data?.sessions || []).some(
    (s) => s.key === playToken,
  );
  const { data: hostData } = useGetHostedSession(playToken, isHost);
  const updateHosted = useUpdateHosted();
  const cancelHosted = useCancelHosted();
  const removePlayer = useRemoveHostedPlayer();
  const confirmRequest = useConfirmHostedRequest();
  const declineRequest = useDeclineHostedRequest();
  const [editing, setEditing] = useState(null);
  // PLAN-012: the method picked before paying (a TLPE venue); none for Xendit
  const [paymentMethod, setPaymentMethod] = useState("");
  const [editError, setEditError] = useState("");

  const raw = data?.data?.session || null;
  usePageTitle(raw ? decodeHTML(raw.title) : "", raw?.kind === "Clinic" ? "Clinic" : "Open Play");
  const mine =
    (spotsData?.data?.spots || []).find((s) => s.session.key === playToken) ||
    null;
  const myLevel =
    (sportsData?.data?.sports || []).find((s) => s.sport === "Pickleball")
      ?.skillLevel || null;

  const session = raw && {
    title: decodeHTML(raw.title),
    // PLAN-009 phase F: a clinic's coach; members of a club only
    clinic: raw.kind === "Clinic",
    coach: raw.coachName ? decodeHTML(raw.coachName) : "",
    club: raw.club
      ? { key: raw.club.key, name: decodeHTML(raw.club.name) }
      : null,
    description: decodeHTML(raw.description || ""),
    day: dayjs(raw.startAt).format("dddd, MMMM D"),
    time: formatTimeRange(raw.startAt, raw.endAt),
    state: raw.cancelled ? "Cancelled" : raw.state,
    venue: decodeHTML(raw.venue.name),
    address: decodeHTML(raw.venue.address || ""),
    logo: getImageUrl(raw.venue.logoUrl),
    directionsUrl: raw.venue.directionsUrl,
    courts: decodeHTML(raw.courts),
    level: levelRange(raw.minLevel, raw.maxLevel),
    levelWarning:
      myLevel && !levelFits(myLevel, raw.minLevel, raw.maxLevel)
        ? `This session is for ${levelRange(raw.minLevel, raw.maxLevel)} — you set ${myLevel}.`
        : "",
    fee: raw.pricePerHead > 0 ? formatPeso(raw.pricePerHead) : "Free",
    paid: raw.pricePerHead > 0,
    payOnline: raw.payOnline,
    // PLAN-009: hosted by a player — the fee is paid to them at the court, not here
    host: raw.host ? decodeHTML(raw.host.firstName) : "",
    payToHost: Boolean(raw.payToHost),
    spots: spotsText(raw.spotsLeft),
    spotsLine: `${raw.spotsTaken} of ${raw.capacity} going`,
    taken: raw.spotsTaken,
    capacity: raw.capacity,
    full: raw.spotsLeft <= 0,
    players: raw.players,
  };
  const open =
    session && (session.state === "Scheduled" || session.state === "Live");
  const paymentMethods = raw?.paymentMethods || [];
  const needsPaymentMethod = paymentMethods.length > 0 && !paymentMethod;
  // PLAN-009 phase D: while it runs and I'm in, my place in line (or my court)
  const { data: queueData } = useGetMyPlayQueue(
    mine?.signupCode,
    session?.state === "Live" && ["Confirmed", "CheckedIn"].includes(mine?.status),
  );
  const queue = queueData?.data?.queue || null;

  // Back from the checkout: ask once whether it's paid (settles it if so)
  const checked = useRef(false);
  useEffect(() => {
    if (
      params.get("checkout") !== "done" ||
      checked.current ||
      !mine ||
      mine.status !== "Pending"
    )
      return;
    checked.current = true;
    payMutation.mutate(mine.signupCode, {
      onSuccess: (response) => {
        if (response?.data?.paid) toast.success("Paid — you're in");
      },
      // BUG-054: a declined TLPE payment comes back here too — say so, and why
      onError: (err) => setActionError(errorText(err)),
      onSettled: () => {
        params.delete("checkout");
        setParams(params, { replace: true });
      },
    });
  }, [params, setParams, mine, payMutation]);

  // BUG-036: the failed checkout is said (actionError) — drop the parameter
  useEffect(() => {
    if (params.get("checkout") !== "failed") return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("checkout");
        return next;
      },
      { replace: true },
    );
  }, [params, setParams]);

  const handleJoin = useCallback(() => {
    setActionError("");
    joinMutation.mutate({ playToken, paymentMethod }, {
      onSuccess: (response) => {
        const checkoutUrl = response?.data?.checkoutUrl;
        if (checkoutUrl) leaveTo(checkoutUrl);
        // PLAN-009: a player-hosted session — the host confirms
        else if (response?.data?.status === "Requested")
          toast.success("Asked to join — you'll be told when the host answers");
        else toast.success("You're in — see you on court");
      },
      onError: (err) => setActionError(errorText(err)),
    });
  }, [joinMutation, playToken, leaveTo, paymentMethod]);

  const handlePay = useCallback(() => {
    if (!mine) return;
    setActionError("");
    payMutation.mutate({ signupCode: mine.signupCode, paymentMethod }, {
      onSuccess: (response) => {
        if (response?.data?.checkoutUrl)
          leaveTo(response.data.checkoutUrl);
        else if (response?.data?.paid) toast.success("Paid — you're in");
      },
      onError: (err) => setActionError(errorText(err)),
    });
  }, [mine, payMutation, leaveTo, paymentMethod]);

  const handleCancel = useCallback(async () => {
    if (!mine) return;
    const paid = mine.paymentStatus === "Paid";
    const asked = mine.status === "Requested";
    const ok = await confirm(
      asked
        ? {
            title: "Withdraw your request?",
            description:
              "The host won't see it any more. You can ask again later.",
            confirmText: "Withdraw",
            cancelText: "Keep it",
            danger: true,
          }
        : {
            title: "Give up your spot?",
            description: paid
              ? `Your ${formatPeso(mine.price)} is refunded to the account you paid with. It can take a few days to show.`
              : "Someone else can take it.",
            confirmText: "Give it up",
            cancelText: "Keep my spot",
            danger: true,
          },
    );
    if (!ok) return;
    setActionError("");
    cancelMutation.mutate(mine.signupCode, {
      onSuccess: (response) =>
        toast.success(
          asked
            ? "Request withdrawn"
            : response?.data?.refunded
              ? `Cancelled — ${formatPeso(response.data.refunded)} is on its way back`
              : "Cancelled",
        ),
      onError: (err) => setActionError(errorText(err)),
    });
  }, [mine, cancelMutation]);

  const hosted = hostData?.data || null;
  const hostPlayers = (hosted?.players || []).map((p) => ({
    ...p,
    name: decodeHTML(p.name),
  }));
  const hostRequests = (hosted?.requests || []).map((p) => ({
    ...p,
    name: decodeHTML(p.name),
    asked: dayjs(p.askedAt).format("MMM D, h:mm A"),
  }));

  // PLAN-009: the host answers a request to join
  const handleAnswer = useCallback(
    (p, accept) =>
      (accept ? confirmRequest : declineRequest).mutate(
        { playToken, signupCode: p.signupCode },
        {
          onSuccess: () =>
            toast.success(accept ? `${p.name} is in` : `Declined ${p.name}`),
          onError: (err) => toast.error(errorText(err)),
        },
      ),
    [playToken, confirmRequest, declineRequest],
  );
  const answeringCode = confirmRequest.isPending
    ? confirmRequest.variables?.signupCode
    : declineRequest.isPending
      ? declineRequest.variables?.signupCode
      : null;

  const handleEditStart = useCallback(() => {
    const h = hosted?.session;
    if (!h) return;
    setEditError("");
    setEditing({
      title: decodeHTML(h.title),
      description: decodeHTML(h.description || ""),
      minLevel: h.minLevel || NOT_SAID,
      maxLevel: h.maxLevel || NOT_SAID,
      capacity: String(h.capacity),
      fee: h.pricePerHead > 0 ? String(h.pricePerHead) : "",
    });
  }, [hosted]);

  const handleEditField = useCallback(
    (name, value) => setEditing((f) => ({ ...f, [name]: value })),
    [],
  );

  const handleEditSave = useCallback(
    (e) => {
      e.preventDefault();
      setEditError("");
      const capacity = Number(editing.capacity);
      const fee = editing.fee.trim() === "" ? 0 : Number(editing.fee);
      if (!editing.title.trim())
        return setEditError("Give the session a name.");
      if (
        !Number.isInteger(capacity) ||
        capacity < 4 ||
        capacity > MAX_HOSTED_PLAYERS
      )
        return setEditError(
          `Most players: between 4 and ${MAX_HOSTED_PLAYERS}.`,
        );
      if (hostedFeeProblem(fee)) return setEditError(hostedFeeProblem(fee));
      return updateHosted.mutate(
        {
          playToken,
          body: {
            title: editing.title.trim(),
            description: editing.description.trim(),
            minLevel: editing.minLevel === NOT_SAID ? "" : editing.minLevel,
            maxLevel: editing.maxLevel === NOT_SAID ? "" : editing.maxLevel,
            capacity,
            pricePerHead: fee,
          },
        },
        {
          onSuccess: () => {
            setEditing(null);
            toast.success("Session saved");
          },
          onError: (err) => setEditError(errorText(err)),
        },
      );
    },
    [editing, playToken, updateHosted],
  );

  const handleRemovePlayer = useCallback(
    async (p) => {
      const ok = await confirm({
        title: `Take ${p.name} off the list?`,
        description:
          "They get an email that their spot is cancelled, and someone else can take it.",
        confirmText: "Take off",
        cancelText: "Keep",
        danger: true,
      });
      if (!ok) return;
      removePlayer.mutate(
        { playToken, signupCode: p.signupCode },
        {
          onSuccess: () => toast.success(`${p.name} is off the list`),
          onError: (err) => toast.error(errorText(err)),
        },
      );
    },
    [playToken, removePlayer],
  );

  const handleCancelHosted = useCallback(async () => {
    const ok = await confirm({
      title: "Cancel this session?",
      description:
        "Everyone who joined gets an email that it's off. Your court booking stays yours.",
      confirmText: "Cancel session",
      cancelText: "Keep it",
      danger: true,
    });
    if (!ok) return;
    cancelHosted.mutate(playToken, {
      onSuccess: () =>
        toast.success("Session cancelled — your court booking stays yours"),
      onError: (err) => toast.error(errorText(err)),
    });
  }, [playToken, cancelHosted]);

  const handleShare = useCallback(async () => {
    const ok = await copyText(window.location.href.split("?")[0]);
    if (ok) toast.success("Link copied — send it to your friends");
    else toast.error("Couldn't copy the link");
  }, []);

  return {
    signedIn,
    profileRedirect,
    returnPath,
    session,
    open,
    mine,
    queue,
    cancelBy: mine?.cancelBy
      ? dayjs(mine.cancelBy).format("ddd, MMM D, h:mm A")
      : "",
    isLoading,
    isFetching,
    notFound: error?.response?.status === 404,
    loadError: error && error?.response?.status !== 404 ? error : null,
    refetch,
    actionError,
    handleJoin,
    handlePay,
    paymentMethods,
    paymentMethod,
    setPaymentMethod,
    needsPaymentMethod,
    handleCancel,
    handleShare,
    isHost,
    hostPlayers,
    hostRequests,
    handleAnswer,
    answeringCode,
    editing,
    editError,
    handleEditStart,
    handleEditCancel: () => setEditing(null),
    handleEditField,
    handleEditSave,
    isSavingEdit: updateHosted.isPending,
    handleRemovePlayer,
    removingCode: removePlayer.isPending
      ? removePlayer.variables?.signupCode
      : null,
    handleCancelHosted,
    isCancellingHosted: cancelHosted.isPending,
    isJoining: joinMutation.isPending || leaving,
    isPaying: payMutation.isPending || leaving,
    isCancelling: cancelMutation.isPending,
  };
};
