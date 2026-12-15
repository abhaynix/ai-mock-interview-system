import { useEffect } from "react";
import { useSelector } from "react-redux";
import { selectUser } from "../redux/userSlice";
import Auth from "../pages/Auth";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

function AuthModel({ onClose }) {
  const userData = useSelector(selectUser);

  useEffect(() => {
    if (userData) {
      onClose();
    }
  }, [userData, onClose]);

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
