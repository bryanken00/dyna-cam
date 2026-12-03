// PLAN-006: a player signed in with Google. The session routes use the plain
// axiosInstance; everything else goes through playerAxios, which sends
// `Authorization: Player <access token>` and renews it with the refresh token
// (once per expiry, shared by every request waiting on it). CR-056: the refresh
// token is an HttpOnly cookie the browser sends to /api/v1/player/session only.
import axios from "axios";

import axiosInstance, { generateIdempotencyKey, REQUEST_TIMEOUT_MS } from "../axios";
import { PLAYER_STORE_KEY, readStoredSignedIn, usePlayerStore } from "../../../store/playerStore";

/** Where the browser goes to sign in; Google brings it back to /signed-in → returnPath. */
export const playerSignInUrl = (returnPath) =>
  `/api/v1/auth/google/start?return=${encodeURIComponent(returnPath)}`;

// BUG-018: a sign-in is bound to the tab that starts it — a secret kept here, sent to
// /start (the API keeps its hash) and back with the code, so a sign-in link made in
// someone else's browser can't sign this player in to that account.
const VERIFIER_KEY = `${import.meta.env.VITE_STORE_KEY}-signin-verifier`;

const newVerifier = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32)); // works on plain http too
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** The address that starts a sign-in from this tab — call it on the tap, not at render. */
export const startPlayerSignInUrl = (returnPath) => {
  let bind = null;
  try {
    const secret = newVerifier();
    sessionStorage.setItem(VERIFIER_KEY, secret);
    bind = secret;
  } catch {
    // Storage blocked: started without it, the API sends the player back to try again
  }
  return `${playerSignInUrl(returnPath)}${bind ? `&bind=${bind}` : ""}`;
};

/**
 * BUG-018 (round 2): does this tab hold a sign-in secret? Without one, a code on
 * `/signed-in` was started on another address of the site (sessionStorage is per
 * address) — don't spend the code, start again here.
 */
export const hasSignInVerifier = () => {
  try {
    return Boolean(sessionStorage.getItem(VERIFIER_KEY));
  } catch {
    return false;
  }
};

/** This tab's sign-in secret, once (forgotten after it's read). */
const takeSignInVerifier = () => {
  try {
    const value = sessionStorage.getItem(VERIFIER_KEY);
    sessionStorage.removeItem(VERIFIER_KEY);
    return value;
  } catch {
    return null;
  }
};

// Trade the sign-in page's single-use code → { accessToken: { token }, refreshToken: { expiresAt } }
// (CR-056: the refresh token itself comes back as an HttpOnly cookie for /api/v1/player/session)
export const startPlayerSessionApi = async (code) => {
  const verifier = takeSignInVerifier();
  const response = await axiosInstance.post("/api/v1/player/session", verifier ? { code, verifier } : { code });
  return response.data;
};

// End this browser's session (the cookie's refresh token stops working, the cookie goes)
export const logoutPlayerApi = async () => {
  const response = await axiosInstance.post("/api/v1/player/session/logout", {});
  return response.data;
};

let refreshing = null;

/**
 * BUG-015: one refresh at a time across every tab of this app (Web Locks), so two
 * tabs never send the same refresh token. CR-056: the token is the one cookie every
 * tab shares — the browser sends the newest, so tabs refreshing in turn are fine;
 * only two at the same moment would send the same one (the API takes that as theft).
 */
export const acrossTabs = (task) =>
  typeof navigator !== "undefined" && navigator.locks?.request
    ? navigator.locks.request(`${PLAYER_STORE_KEY}-refresh`, task)
    : task();

/** One refresh with the refresh cookie; resolves to the new access token. */
const refreshOnce = async () => {
  // Signed out in another tab since this one last looked: stay signed out
  if (!readStoredSignedIn()) {
    usePlayerStore.getState().clear();
    throw new Error("Not signed in");
  }
  try {
    // A hung request mustn't hold the cross-tab lock (every tab's signed-in calls wait on it)
    const response = await axiosInstance.post("/api/v1/player/session/refresh", {}, { timeout: 15 * 1000 });
    const { accessToken } = response.data.data;
    // Signed out (here or in another tab) while this was in flight: don't sign back in —
    // drop the new session on the server too (its cookie just came back)
    if (!readStoredSignedIn()) {
      axiosInstance.post("/api/v1/player/session/logout", {}).catch(() => {});
      throw new Error("Signed out");
    }
    usePlayerStore.getState().setSession({ accessToken: accessToken.token });
    return accessToken.token;
  } catch (error) {
    if (error?.response?.status === 401) usePlayerStore.getState().clear();
    throw error;
  }
};

/** BUG-015 (round 2): resolves once any refresh in flight in this tab has finished. */
export const refreshSettled = () => (refreshing ? refreshing.then(() => undefined, () => undefined) : Promise.resolve());

/**
 * A fresh access token from the refresh cookie. A 401 means the session is over
 * (signed out elsewhere, blocked, or a copied token) → signed out here.
 * @returns {Promise<string>}
 */
export const refreshPlayerSession = () => {
  if (!refreshing) {
    refreshing = acrossTabs(refreshOnce).finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
};

// BUG-048: same give-up time as the plain instance
const playerAxios = axios.create({
  timeout: REQUEST_TIMEOUT_MS,
  headers: { "Content-Type": "application/json" },
});

playerAxios.interceptors.request.use(async (config) => {
  const token = usePlayerStore.getState().accessToken || (await refreshPlayerSession());
  config.headers.Authorization = `Player ${token}`;
  if (config.method?.toLowerCase() === "post" && !config.headers["Idempotency-Key"]) {
    // Not crypto.randomUUID(): browsers only have it on https / localhost, and the
    // player pages are also opened over plain http on the LAN in development
    config.headers["Idempotency-Key"] = generateIdempotencyKey();
  }
  return config;
});

playerAxios.interceptors.response.use(undefined, async (error) => {
  const { config, response } = error;
  if (response?.status === 401 && response.data?.code === "TOKEN_EXPIRED" && !config._retried) {
    config._retried = true;
    usePlayerStore.getState().setAccessToken(null);
    const token = await refreshPlayerSession();
    config.headers.Authorization = `Player ${token}`;
    return playerAxios(config);
  }
  // Blocked, signed out elsewhere, or no session: this browser is signed out too
  if (response?.status === 401) usePlayerStore.getState().clear();
  return Promise.reject(error);
});

// The signed-in player → { player: { firstName, middleName, lastName, name, email, photoUrl,
// phone, profileComplete } } — until profileComplete, the names are Google's (to pre-fill)
export const getPlayerMeApi = async () => {
  const response = await playerAxios.get("/api/v1/player/me");
  return response.data;
};

// Save the profile (first sign-in, or later). body: { firstName, middleName?, lastName, phone }
export const updatePlayerProfileApi = async (body) => {
  const response = await playerAxios.patch("/api/v1/player/me", body);
  return response.data;
};

// CR-052: the player's own picture (never Google's). file: a JPG / PNG / WebP ≤ 5 MB
// → { player } with photoUrl a signed link (a 512 px square)
export const uploadPlayerPhotoApi = async (file) => {
  const formData = new FormData();
  formData.append("photo", file);
  // multipart, not the instance's JSON default (axios would turn the form into JSON)
  const response = await playerAxios.put("/api/v1/player/me/photo", formData, {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: 2 * 60 * 1000, // up to 5 MB over mobile data
  });
  return response.data;
};

// CR-052: no picture → { player } with photoUrl null
export const removePlayerPhotoApi = async () => {
  const response = await playerAxios.delete("/api/v1/player/me/photo");
  return response.data;
};

// The game log → { upcoming: [booking], past: [booking], pagination }
// booking: { bookingCode, venueName, courtName, startAt, endAt, status, paymentStatus, price,
//            bookingUrl, pay, games: [{ startAt, endAt, status, gameUrl, driveUrl }] }
// pay (CR-057): { total, payBy, bookings, manageToken } while it waits for payment, else null —
//   the whole order's total (one checkout pays it all)
export const getPlayerGamesApi = async ({ page = 1, limit = 10 } = {}) => {
  const response = await playerAxios.get("/api/v1/player/games", { params: { page, limit } });
  return response.data;
};

// CR-057: the player's booking still waiting for payment (one order at most, BUG-042)
// → { hold: { venueName, startAt, bookingUrl, total, payBy, bookings, manageToken } | null }
export const getOpenHoldApi = async () => {
  const response = await playerAxios.get("/api/v1/player/bookings/open-hold");
  return response.data;
};

// Book as the signed-in player. body: { date, slots: [{ courtKey, startTime }], phone?, payMethod }
// (CR-047: neighbouring hours on a court join into one booking; several are paid in one checkout)
// 201 { bookingCode, manageToken, manageUrl, checkoutUrl, bookings: [...], total } — the first
// booking's links; checkoutUrl pays everything
export const createPlayerBookingApi = async ({ bookingToken, body }) => {
  const response = await playerAxios.post(`/api/v1/public/book/${bookingToken}/bookings`, body);
  return response.data;
};

// ── PLAN-009 phase B: sport profile, follows, Book again ─────────────────────

// → { sports: [{ sport, skillLevel, duprId, duprRating, duprVerified }] }
export const getPlayerSportsApi = async () => {
  const response = await playerAxios.get("/api/v1/player/sports");
  return response.data;
};

// body: { sport, skillLevel?, duprId?, duprRating? } — omitted / "" = not said → { sports }
export const savePlayerSportApi = async (body) => {
  const response = await playerAxios.put("/api/v1/player/sports", body);
  return response.data;
};

// → { venues: [{ key, name, address, logoUrl, directionsUrl, amenities, bookingToken }] }
export const getPlayerFollowsApi = async () => {
  const response = await playerAxios.get("/api/v1/player/follows");
  return response.data;
};

// Follow / unfollow a venue by its public key → { following }
export const followVenueApi = async (venueKey) => {
  const response = await playerAxios.post(`/api/v1/player/follows/${venueKey}`);
  return response.data;
};
export const unfollowVenueApi = async (venueKey) => {
  const response = await playerAxios.delete(`/api/v1/player/follows/${venueKey}`);
  return response.data;
};

// Venues booked lately (Book again), same shape as follows → { venues }
export const getRecentVenuesApi = async () => {
  const response = await playerAxios.get("/api/v1/player/recent-venues");
  return response.data;
};

// ── PLAN-009 phase C: Open Play spots ────────────────────────────────────────

// PLAN-012: a pay call's body — the method picked on our page (TLPE venues), else empty
const payBody = (paymentMethod) => (paymentMethod ? { paymentMethod } : {});

// Take a spot → { signupCode, status: "Confirmed"|"Pending", checkoutUrl } (pay at checkoutUrl).
// Takes the playToken, or { playToken, paymentMethod } (PLAN-012)
export const joinOpenPlayApi = async (arg) => {
  const { playToken, paymentMethod } = typeof arg === "string" ? { playToken: arg } : arg;
  const response = await playerAxios.post(`/api/v1/player/play/sessions/${playToken}/join`, payBody(paymentMethod));
  return response.data;
};

// My spots → { spots: [{ signupCode, status, paymentStatus, price, holdExpiresAt, cancelBy,
//   session: { key, title, startAt, endAt, state, venueName, courts } }] }
export const getMyPlaySpotsApi = async (when = "upcoming") => {
  const response = await playerAxios.get("/api/v1/player/play/signups", { params: { when } });
  return response.data;
};

// The spot's checkout (again) → { paid, checkoutUrl }. Takes the signupCode, or
// { signupCode, paymentMethod } (PLAN-012)
export const payPlaySpotApi = async (arg) => {
  const { signupCode, paymentMethod } = typeof arg === "string" ? { signupCode: arg } : arg;
  const response = await playerAxios.post(`/api/v1/player/play/signups/${signupCode}/pay`, payBody(paymentMethod));
  return response.data;
};

// Give the spot up → { refunded, refundFailed } (pesos)
export const cancelPlaySpotApi = async (signupCode) => {
  const response = await playerAxios.post(`/api/v1/player/play/signups/${signupCode}/cancel`);
  return response.data;
};

// PLAN-009 phase D: my place in the session's queue →
// { queue: { state: "waiting"|"next"|"playing"|"resting"|"notCheckedIn"|"out", place?, court?,
//   partners?, opponents?, gamesAhead?, waiting, gamesPlayed, session, paused } }
export const getMyPlayQueueApi = async (signupCode) => {
  const response = await playerAxios.get(`/api/v1/player/play/signups/${signupCode}/queue`);
  return response.data;
};

// ── PLAN-009 phase E: tournaments ────────────────────────────────────────────

// Register a team (the caller is captain) → { teamCode, status, inviteUrl, checkoutUrl }
export const registerTeamApi = async ({ tournamentKey, divisionKey, name, paymentMethod }) => {
  const response = await playerAxios.post(
    `/api/v1/player/tournaments/${tournamentKey}/divisions/${divisionKey}/register`,
    { ...(name ? { name } : {}), ...payBody(paymentMethod) },
  );
  return response.data;
};

// Join a team as its partner → { registered }
export const joinTeamApi = async (inviteToken) => {
  const response = await playerAxios.post(`/api/v1/player/tournaments/invites/${inviteToken}/join`, {});
  return response.data;
};

// My teams → { teams: [{ teamCode, name, status, paymentStatus, captain, inviteUrl, canWithdraw, tournament, matches }] }
export const getMyTeamsApi = async () => (await playerAxios.get("/api/v1/player/tournaments/mine")).data;

// The entry's checkout (again), captain only → { paid, checkoutUrl }. Takes the teamCode, or
// { teamCode, paymentMethod } (PLAN-012)
export const payTeamApi = async (arg) => {
  const { teamCode, paymentMethod } = typeof arg === "string" ? { teamCode: arg } : arg;
  return (await playerAxios.post(`/api/v1/player/tournaments/teams/${teamCode}/pay`, payBody(paymentMethod))).data;
};

// Withdraw before the draw, captain only → { refunded, refundFailed }
export const withdrawTeamApi = async (teamCode) =>
  (await playerAxios.post(`/api/v1/player/tournaments/teams/${teamCode}/withdraw`, {})).data;

// ── PLAN-009 phase F: clubs ──────────────────────────────────────────────────

// → { clubs: [{ key, name, venueName, members, status: "Active"|"Pending", admin }] }
export const getMyClubsApi = async () => (await playerAxios.get("/api/v1/player/clubs")).data;
// → { status: "Active"|"Pending" }
export const joinClubApi = async (key) => (await playerAxios.post(`/api/v1/player/clubs/${key}/join`, {})).data;
export const leaveClubApi = async (key) => (await playerAxios.post(`/api/v1/player/clubs/${key}/leave`, {})).data;

// ── PLAN-009: hosting Open Play on my booking (the fee is paid to me at the court) ──

// → { bookings: [{ key, venueName, courtName, startAt, endAt, minutes, group }], minHours }
export const getHostableBookingsApi = async () => (await playerAxios.get("/api/v1/player/play/hostable-bookings")).data;
// body: { bookingKeys, title, description?, minLevel?, maxLevel?, capacity, pricePerHead } → { playToken, url }
export const hostSessionApi = async (body) => (await playerAxios.post("/api/v1/player/play/hosted", body)).data;
// → { sessions: [{ key, title, startAt, endAt, state, venueName, capacity, taken, requests, fee }] }
export const getMyHostedApi = async () => (await playerAxios.get("/api/v1/player/play/hosted")).data;
// → { session: { key, title, description, minLevel, maxLevel, capacity, pricePerHead, state },
//     players: [{ signupCode, name, level }], requests: [{ signupCode, name, level, askedAt }] }
export const getHostedSessionApi = async (playToken) => (await playerAxios.get(`/api/v1/player/play/hosted/${playToken}`)).data;
export const updateHostedApi = async ({ playToken, body }) => (await playerAxios.put(`/api/v1/player/play/hosted/${playToken}`, body)).data;
export const cancelHostedApi = async (playToken) => (await playerAxios.post(`/api/v1/player/play/hosted/${playToken}/cancel`, {})).data;
export const removeHostedPlayerApi = async ({ playToken, signupCode }) =>
  (await playerAxios.post(`/api/v1/player/play/hosted/${playToken}/signups/${signupCode}/remove`, {})).data;
// PLAN-009: joining a hosted session is a request — the host confirms or declines it
export const confirmHostedRequestApi = async ({ playToken, signupCode }) =>
  (await playerAxios.post(`/api/v1/player/play/hosted/${playToken}/signups/${signupCode}/confirm`, {})).data;
export const declineHostedRequestApi = async ({ playToken, signupCode }) =>
  (await playerAxios.post(`/api/v1/player/play/hosted/${playToken}/signups/${signupCode}/decline`, {})).data;

// ── PLAN-009: in-app notifications ───────────────────────────────────────────
// → { notifications: [{ id, kind, title, body, link, read, at }], unread }
export const getNotificationsApi = async () => (await playerAxios.get("/api/v1/player/notifications")).data;
// body: { ids? } — none = all
export const readNotificationsApi = async (ids) =>
  (await playerAxios.post("/api/v1/player/notifications/read", ids ? { ids } : {})).data;
