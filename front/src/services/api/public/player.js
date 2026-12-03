// PLAN-006: a player signed in with Google. The session routes use the plain
// axiosInstance; everything else goes through playerAxios, which sends
// `Authorization: Player <access token>` and renews it with the refresh token
// (once per expiry, shared by every request waiting on it). CR-056: the refresh
// token is an HttpOnly cookie the browser sends to /api/v1/player/session only.
import axios from "axios";

import axiosInstance, { generateIdempotencyKey } from "../axios";
import { usePlayerStore } from "../../../store/playerStore";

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
// (CR-056: the refresh token itself comes back as an HttpOnly cookie)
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

/**
 * Run `task` with no other tab of this site refreshing at the same moment (Web
 * Locks): every tab shares the one cookie, and the API takes each refresh token
 * once — two tabs sending it together would look like a stolen token and end the
 * session. Browsers without Web Locks run it straight away.
 */
const acrossTabs = (task) =>
  typeof navigator !== "undefined" && navigator.locks?.request
    ? navigator.locks.request(`${import.meta.env.VITE_STORE_KEY}-player-refresh`, task)
    : task();

let refreshing = null;

/**
 * A fresh access token from the refresh cookie. A 401 means the session is over
 * (signed out elsewhere, blocked, or a copied token) → signed out here.
 * @returns {Promise<string>}
 */
export const refreshPlayerSession = () => {
  if (!refreshing) {
    const signedIn = usePlayerStore.getState().signedIn;
    const request = signedIn
      ? acrossTabs(() => axiosInstance.post("/api/v1/player/session/refresh", {}))
      : Promise.reject(new Error("Not signed in"));
    refreshing = request
      .then((response) => {
        const { accessToken } = response.data.data;
        usePlayerStore.getState().setSession({ accessToken: accessToken.token });
        return accessToken.token;
      })
      .catch((error) => {
        if (!signedIn || error?.response?.status === 401) usePlayerStore.getState().clear();
        throw error;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
};

const playerAxios = axios.create({ headers: { "Content-Type": "application/json" } });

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

// The game log → { upcoming: [booking], past: [booking], pagination }
// booking: { bookingCode, venueName, courtName, startAt, endAt, status, paymentStatus, price,
//            bookingUrl, games: [{ startAt, endAt, status, gameUrl, driveUrl }] }
export const getPlayerGamesApi = async ({ page = 1, limit = 10 } = {}) => {
  const response = await playerAxios.get("/api/v1/player/games", { params: { page, limit } });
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
