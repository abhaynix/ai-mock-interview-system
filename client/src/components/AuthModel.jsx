import { useEffect } from "react";
import { useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { selectUser } from "../redux/userSlice";
import { isAdminUser } from "../utils/adminFormat";
import Auth from "../pages/Auth";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

function AuthModel({ onClose }) {
  const userData = useSelector(selectUser);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (userData) {
      if (isAdminUser(userData)) {
        navigate("/admin", { replace: true });
      } else if (location.pathname === "/") {
        // Signed in from the landing page: go straight to the app
        navigate("/dashboard", { replace: true });
      }
      onClose();
    }
  }, [userData, onClose, navigate, location.pathname]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md p-6 sm:p-8">
        <DialogTitle className="sr-only">Sign in</DialogTitle>
        <Auth isModal />
      </DialogContent>
    </Dialog>
  );
}

export default AuthModel;
