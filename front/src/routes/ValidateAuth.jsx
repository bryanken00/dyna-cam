import { Navigate, Outlet, useLocation } from "react-router";

export const Auth = ({ store, redirect }) => {
  const token = store((state) => state.token);
  const mustChangePassword = store(
    (state) => state.userData?.mustChangePassword,
  );
  const location = useLocation();
  const { pathname } = location;

  if (!token) {
    // CR-059: remember the page, so signing in comes back to it (UnAuth)
    return <Navigate to={redirect} replace state={{ from: location }} />;
  }

  // A forced password change is pending (e.g. the seeded Owner's first login).
  // The backend refuses everything else until it is done, so the only
  // reachable page is Account Settings, where the password form lives.
  // `redirect` is the portal root ("/admin").
  const settingsPath = `${redirect}/account-settings`;
  if (mustChangePassword && pathname.replace(/\/+$/, "") !== settingsPath) {
    return <Navigate to={settingsPath} replace />;
  }

  return <Outlet />;
};

/**
 * CR-059: after signing in, the page the user was sent away from (Auth's
 * `state.from`) — only inside the same portal ("/admin/…", "/backoffice/…"),
 * never another site or the other portal; else null.
 */
const returnPath = (from, redirect) => {
  const root = `/${String(redirect).split("/")[1] || ""}`;
  const path = typeof from?.pathname === "string" ? from.pathname : "";
  if (!path.startsWith(`${root}/`) || path.startsWith("//")) return null;
  return `${path}${from.search || ""}${from.hash || ""}`;
};

export const UnAuth = ({ store, redirect }) => {
  const token = store((state) => state.token);
  const { state } = useLocation();

  if (token) {
    return <Navigate to={returnPath(state?.from, redirect) || redirect} replace />;
  }

  return <Outlet />;
};
