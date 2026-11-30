import { Navigate } from "react-router";
import Spinner from "../components/Spinner";
import { usePermissions } from "../hooks/usePermissions";
import { filterNavigationByPermissions } from "../utils/filterNavigation";

/**
 * BUG-026: where a signed-in staff member lands (`/admin/home`) — the first sidebar page
 * their permissions open, so staff without Dashboard don't start on Access Denied.
 * Nothing allowed → Account Settings, which every signed-in user can open.
 */
const AdminHome = ({ navigations }) => {
  const { hasPermission, isLoading, error } = usePermissions();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Spinner size="large" tip="Loading permissions..." />
      </div>
    );
  }

  // The Dashboard's <ProtectedRoute> shows the permissions error with a Reload button
  if (error) return <Navigate to="/admin/dashboard" replace />;

  const first = filterNavigationByPermissions(
    navigations.filter((page) => page.isShow),
    hasPermission,
  )
    .flatMap((page) =>
      page.children ? page.children.filter((child) => child.isShow) : [page],
    )
    .find((page) => page.route);

  return <Navigate to={first?.route || "/admin/account-settings"} replace />;
};

export default AdminHome;
