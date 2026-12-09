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
import { formatPeso } from "../../../utils/dynaCam";
import { dateRange } from "../../../utils/tournaments";
import {
  useGetMyTeams,
  useGetTournament,
  usePayTeam,
  useRegisterTeam,
  useWithdrawTeam,
} from "../../../services/requests/public/tournaments";
import { useProfileRedirect } from "../../../services/requests/public/player";
import { usePageTitle } from "../../../hooks/usePageTitle";

const errorText = (err) =>
  apiErrorMessage(err) || (err?.response ? "Something went wrong — please try again." : "Couldn't reach DGSports — check your connection.");

/**
 * `/events/:key` (PLAN-009 phase E): a tournament — its divisions (register a
 * team), the player's own entry (pay, send the invite, withdraw), and each
 * division's draw, standings and schedule. Back from paying (`?checkout=done`)
 * the entry's payment is checked once.
 */
export const useEventHooks = () => {
  const { tournamentKey } = useParams();
  const [params, setParams] = useSearchParams();
  const signedIn = usePlayerSignedIn();
  const returnPath = `/events/${tournamentKey}`;
  const profileRedirect = useProfileRedirect(returnPath);
  const { data, isLoading, error, refetch, isFetching } = useGetTournament(tournamentKey);
  const { data: teamsData } = useGetMyTeams();
  const register = useRegisterTeam();
  const { leaving, leaveTo } = useLeavingPage(); // BUG-048
  const pay = usePayTeam();
  const withdraw = useWithdrawTeam();
  // BUG-027: each division's own team name, by its key
  const [teamNames, setTeamNames] = useState({});
  // PLAN-012: the method picked before paying an entry fee (a TLPE venue); none for Xendit
  const [paymentMethod, setPaymentMethod] = useState("");
  // BUG-036: back from a cancelled or declined checkout (?checkout=failed) — say so
  const [actionError, setActionError] = useState(() =>
    params.get("checkout") === "failed" ? "The payment didn't go through — nothing was charged." : "",
  );

  const raw = data?.data || null;
  usePageTitle(raw?.tournament?.name ? decodeHTML(raw.tournament.name) : "", "Tournament");
  const myTeams = (teamsData?.data?.teams || []).filter(
    (t) => t.tournament.key === tournamentKey && ["Pending", "Registered"].includes(t.status),
  );

  const checked = useRef(false);
  useEffect(() => {
    const pending = myTeams.find((t) => t.captain && t.paymentStatus === "Unpaid");
    if (params.get("checkout") !== "done" || checked.current || !pending) return;
    checked.current = true;
    pay.mutate(pending.teamCode, {
      onSuccess: (res) => res?.data?.paid && toast.success("Paid — your entry is in"),
      // BUG-054: a declined TLPE payment comes back here too — say so, and why
      onError: (err) => setActionError(errorText(err)),
      onSettled: () => {
        params.delete("checkout");
        setParams(params, { replace: true });
      },
    });
  }, [params, setParams, myTeams, pay]);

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

  const handleRegister = useCallback(
    (division) => {
      setActionError("");
      register.mutate(
        {
          tournamentKey,
          divisionKey: division.key,
          name: (teamNames[division.key] || "").trim(),
          ...(division.entryFee > 0 && paymentMethod ? { paymentMethod } : {}),
        },
        {
          onSuccess: (res) => {
            if (res?.data?.checkoutUrl) leaveTo(res.data.checkoutUrl);
            else toast.success(res?.message || "Registered");
            setTeamNames((names) => ({ ...names, [division.key]: "" }));
          },
          onError: (err) => setActionError(errorText(err)),
        },
      );
    },
    [register, tournamentKey, teamNames, leaveTo, paymentMethod],
  );

  const handleTeamName = useCallback(
    (division, value) => setTeamNames((names) => ({ ...names, [division.key]: value })),
    [],
  );

  const handlePay = useCallback(
    (team) => {
      setActionError("");
      pay.mutate({ teamCode: team.teamCode, paymentMethod }, {
        onSuccess: (res) => {
          if (res?.data?.checkoutUrl) leaveTo(res.data.checkoutUrl);
          else if (res?.data?.paid) toast.success("Paid");
        },
        onError: (err) => setActionError(errorText(err)),
      });
    },
    [pay, leaveTo, paymentMethod],
  );

  const handleCopyInvite = useCallback(async (team) => {
    const ok = await copyText(team.inviteUrl);
    if (ok) toast.success("Invite copied — send it to your partner");
    else toast.error("Couldn't copy the invite");
  }, []);

  const handleWithdraw = useCallback(
    async (team) => {
      const paid = team.paymentStatus === "Paid";
      const ok = await confirm({
        title: "Withdraw your team?",
        description: paid ? `Your ${formatPeso(team.price)} entry fee is refunded to the account you paid with.` : "Your place goes to someone else.",
        confirmText: "Withdraw",
        cancelText: "Stay in",
        danger: true,
      });
      if (!ok) return;
      setActionError("");
      withdraw.mutate(team.teamCode, {
        onSuccess: (res) => toast.success(res?.data?.refunded ? `Withdrawn — ${formatPeso(res.data.refunded)} is on its way back` : "Withdrawn"),
        onError: (err) => setActionError(errorText(err)),
      });
    },
    [withdraw],
  );

  const t = raw?.tournament;
  const paymentMethods = t?.paymentMethods || [];
  const inDivision = (division) => myTeams.some((m) => m.divisionName === division.name);
  // PLAN-012: the picker shows while something here is waiting to be paid for
  const somethingToPay =
    myTeams.some((m) => m.captain && m.paymentStatus === "Unpaid") ||
    (Boolean(t?.registrationOpen) &&
      (raw?.divisions || []).some((d) => d.entryFee > 0 && !d.drawOut && d.spotsLeft > 0 && !inDivision(d)));
  return {
    signedIn,
    profileRedirect,
    returnPath,
    tournament: t && {
      name: decodeHTML(t.name),
      description: decodeHTML(t.description || ""),
      when: `${dateRange(t.startDate, t.endDate)} · ${t.dailyStart}–${t.dailyEnd === "24:00" ? "midnight" : t.dailyEnd}`,
      venue: decodeHTML(t.venueName),
      address: decodeHTML(t.address || ""),
      directionsUrl: t.directionsUrl,
      courts: t.courts.map(decodeHTML).join(", "),
      registrationOpen: t.registrationOpen,
      closes: dayjs(t.registrationClosesAt).format("ddd, MMM D, h:mm A"),
      status: t.status,
    },
    divisions: raw?.divisions || [],
    myTeams,
    inDivision,
    paymentMethods,
    paymentMethod,
    setPaymentMethod,
    showPaymentMethods: signedIn && paymentMethods.length > 0 && somethingToPay,
    needsPaymentMethod: paymentMethods.length > 0 && !paymentMethod,
    teamName: (division) => teamNames[division.key] || "",
    handleTeamName,
    handleRegister,
    handlePay,
    handleCopyInvite,
    handleWithdraw,
    isRegistering: register.isPending || leaving,
    isPaying: pay.isPending || leaving,
    isWithdrawing: withdraw.isPending,
    actionError,
    isLoading,
    isFetching,
    notFound: error?.response?.status === 404,
    loadError: error && error?.response?.status !== 404 ? error : null,
    refetch,
  };
};
