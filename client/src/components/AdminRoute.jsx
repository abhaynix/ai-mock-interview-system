import { Navigate, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { selectIsAuthenticated, selectUser } from "../redux/userSlice";
import { isAdminUser } from "../utils/adminFormat";
import { LoadingState } from "@/components/shared/StateBlocks";

function AdminRoute({ sessionReady, children }) {
  const location = useLocation();
  const isAuthenticated = useSelector(selectIsAuthenticated);
  const userData = useSelector(selectUser);

  if (!sessionReady) {
    return (
      <div className="mx-auto w-full max-w-5xl px-5 py-16">
        <LoadingState label="Verifying administrator access…" />
      </div>
    );
  }

  if (!isAuthenticated || !userData) {
    return <Navigate to="/auth" replace state={{ from: location }} />;
  }

  if (!isAdminUser(userData)) {
    return <Navigate to="/" replace />;
  }

  return children;
}

export default AdminRoute;
