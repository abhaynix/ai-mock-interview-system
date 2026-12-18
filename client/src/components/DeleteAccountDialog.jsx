import { useState } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { signOut } from "firebase/auth";
import { AlertCircle, Trash2 } from "lucide-react";
import api from "../api";
import { auth } from "../utils/firebase";
import { setUserData } from "../redux/userSlice";
import { clearStoredReferralCode } from "../utils/referral";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";

export const DELETE_CONFIRMATION_WORD = "DELETE";

export default function DeleteAccountDialog() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  const canDelete = confirmation === DELETE_CONFIRMATION_WORD && !deleting;

  const handleOpenChange = (nextOpen) => {
    // Closing mid-request would hide the outcome of an irreversible action
    if (deleting) return;
    setOpen(nextOpen);
    if (!nextOpen) {
      setConfirmation("");
      setError("");
    }
  };

  const handleDelete = async () => {
    if (!canDelete) return;
    setDeleting(true);
    setError("");
    try {
      await api.delete("/api/user/account", {
        data: { confirmation: DELETE_CONFIRMATION_WORD },
      });
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Could not delete your account. Check your connection and try again.",
      );
      setDeleting(false);
      return;
    }

    // The account is gone; everything below is local cleanup
    try {
      if (auth) await signOut(auth);
    } catch {
      // Firebase user was deleted server-side, so a failed local sign-out is harmless
    }
    try {
      sessionStorage.removeItem("activeInterviewId");
      clearStoredReferralCode();
    } catch {
      // Storage can be unavailable (private mode)
    }
    dispatch(setUserData(null));
    navigate("/", { replace: true });
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger
        render={
          <Button type="button" variant="destructive">
            <Trash2 className="size-3.5" aria-hidden="true" />
            Delete account
          </Button>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete your account permanently?</AlertDialogTitle>
          <AlertDialogDescription>
            This cannot be undone. The following will be deleted right away:
          </AlertDialogDescription>
        </AlertDialogHeader>

        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Your account and sign-in</li>
          <li>All interview history and reports</li>
          <li>Your saved resume and profile</li>
          <li>Your remaining credits, with no refund</li>
        </ul>

        <div className="space-y-2">
          <Label htmlFor="delete-account-confirmation">
            Type <span className="font-mono font-semibold text-foreground">{DELETE_CONFIRMATION_WORD}</span> to confirm
          </Label>
          <Input
            id="delete-account-confirmation"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            disabled={deleting}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="font-mono"
          />
        </div>

        {error && (
          <Alert variant="destructive" role="alert">
            <AlertCircle className="size-4" aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>Keep my account</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!canDelete}
            onClick={handleDelete}
          >
            {deleting ? (
              <>
                <Spinner className="size-3.5" />
                Deleting…
              </>
            ) : (
              "Delete forever"
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
