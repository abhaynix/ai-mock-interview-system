import { useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { signOut } from "firebase/auth";
import { toast } from "sonner";
import { AlertCircle, Trash2 } from "lucide-react";
import api from "../api";
import { auth } from "../utils/firebase";
import { selectUser, setUserData } from "../redux/userSlice";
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

export const EMAIL_MISMATCH_MESSAGE = "Email does not match your current account";

const STEP_WARNING = 1;
const STEP_EMAIL = 2;
const STEP_FINAL = 3;

// Same rule the server applies, so a match here is a match there.
const normalizeEmail = (value) => (typeof value === "string" ? value.trim().toLowerCase() : "");

export default function DeleteAccountDialog() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector(selectUser);
  const accountEmail = normalizeEmail(user?.email);

  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(STEP_WARNING);
  const [email, setEmail] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  // State updates are async; a ref stops a fast double click from sending two requests
  const inFlight = useRef(false);

  const typedEmail = normalizeEmail(email);
  const emailMatches = Boolean(accountEmail) && typedEmail === accountEmail;
  const showMismatch = typedEmail.length > 0 && !emailMatches;

  const reset = () => {
    setStep(STEP_WARNING);
    setEmail("");
    setError("");
  };

  const handleOpenChange = (nextOpen) => {
    // Closing mid-request would hide the outcome of an irreversible action
    if (inFlight.current) return;
    setOpen(nextOpen);
    if (!nextOpen) reset();
  };

  const handleEmailSubmit = (event) => {
    event.preventDefault();
    if (!emailMatches) return;
    setError("");
    setStep(STEP_FINAL);
  };

  const handleDelete = async () => {
    if (inFlight.current || !emailMatches) return;
    inFlight.current = true;
    setDeleting(true);
    setError("");
    try {
      await api.delete("/api/user/account", { data: { email: email.trim() } });
    } catch (err) {
      const message =
        err.response?.data?.message ||
        "Could not delete your account. Check your connection and try again.";
      // A 400 means the server rejected the email, so retrying this step cannot succeed
      if (err.response?.status === 400) setStep(STEP_EMAIL);
      setError(message);
      inFlight.current = false;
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
    toast.success("Your account has been deleted.");
    navigate("/", { replace: true });
  };

  const errorAlert = error ? (
    <Alert variant="destructive" role="alert">
      <AlertCircle className="size-4" aria-hidden="true" />
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  ) : null;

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
        <p className="font-mono text-xs text-muted-foreground">Step {step} of 3</p>

        {step === STEP_WARNING && (
          <div key="warning" className="reveal grid gap-6">
            <AlertDialogHeader>
              <AlertDialogTitle>Are you sure you really want to delete your account?</AlertDialogTitle>
              <AlertDialogDescription>
                This is permanent and cannot be undone. The following will be deleted right away:
              </AlertDialogDescription>
            </AlertDialogHeader>

            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Your account and sign-in, on every device</li>
              <li>All interview history and reports</li>
              <li>Your saved resume and profile</li>
              <li>Your remaining credits, with no refund</li>
            </ul>

            <AlertDialogFooter>
              <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
              <AlertDialogAction type="button" variant="destructive" onClick={() => setStep(STEP_EMAIL)}>
                Yes, continue
              </AlertDialogAction>
            </AlertDialogFooter>
          </div>
        )}

        {step === STEP_EMAIL && (
          <form key="email" onSubmit={handleEmailSubmit} className="reveal space-y-4" noValidate>
            <AlertDialogHeader>
              <AlertDialogTitle>Verify your email address</AlertDialogTitle>
              <AlertDialogDescription>
                Type the email address of the account you are signed in with to confirm it is you.
              </AlertDialogDescription>
            </AlertDialogHeader>

            <div className="space-y-2">
              <Label htmlFor="delete-account-email">Registered email address</Label>
              <Input
                id="delete-account-email"
                type="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setError("");
                }}
                autoFocus
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={showMismatch || undefined}
                aria-describedby={showMismatch ? "delete-account-email-error" : undefined}
              />
              {showMismatch && (
                <p id="delete-account-email-error" role="alert" className="text-sm text-destructive">
                  {EMAIL_MISMATCH_MESSAGE}
                </p>
              )}
              {!accountEmail && (
                <p role="alert" className="text-sm text-destructive">
                  We could not read the email on your account. Refresh the page and try again.
                </p>
              )}
            </div>

            {errorAlert}

            <AlertDialogFooter>
              <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
              <Button type="submit" variant="destructive" disabled={!emailMatches}>
                Continue
              </Button>
            </AlertDialogFooter>
          </form>
        )}

        {step === STEP_FINAL && (
          <div key="final" className="reveal grid gap-6">
            <AlertDialogHeader>
              <AlertDialogTitle>
                This is your final confirmation. Permanently delete your account?
              </AlertDialogTitle>
              <AlertDialogDescription>
                Deleting <span className="break-all font-semibold text-foreground">{user?.email}</span> removes all
                of its data and signs you out. You cannot get it back.
              </AlertDialogDescription>
            </AlertDialogHeader>

            {errorAlert}

            <AlertDialogFooter>
              {/* Focus starts on the safe choice */}
              <AlertDialogCancel type="button" disabled={deleting} autoFocus>
                No, keep my account
              </AlertDialogCancel>
              <AlertDialogAction
                type="button"
                variant="destructive"
                disabled={deleting || !emailMatches}
                onClick={handleDelete}
              >
                {deleting ? (
                  <>
                    <Spinner className="size-3.5" />
                    Deleting…
                  </>
                ) : (
                  "Yes, delete my account"
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </div>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
