import { useEffect, useRef } from "react";
import { FcGoogle } from "react-icons/fc";
import { AlertCircle, Gift, Sparkles, Terminal } from "lucide-react";
import { signInWithPopup } from "firebase/auth";
import { auth, provider } from "../utils/firebase";
import { useDispatch, useSelector } from "react-redux";
import {
  setUserData,
  setLoading,
  setError,
  selectUser,
  selectIsAuthenticated,
  selectIsLoading,
} from "../redux/userSlice";
import { useNavigate, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { appConfig, isFirebaseConfigured } from "../config";
import api from "../api";
import {
  clearStoredReferralCode,
  getStoredReferralCode,
} from "../utils/referral";
import { isAdminUser } from "../utils/adminFormat";
import { getAuthErrorMessage, isSilentCancel } from "../utils/authErrors";
import { GrainBackground } from "@/components/backdrop";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";

function Auth({ isModal = false }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();

  const loading = useSelector(selectIsLoading);
  const isAuthenticated = useSelector(selectIsAuthenticated);
  const userData = useSelector(selectUser);
  const authError = useSelector((state) => state.user.error);

  // Redux `loading` only changes after a re-render, so a fast double click
  // could start two sign-ins. A ref blocks the second one synchronously.
  const signInInFlight = useRef(false);

  useEffect(() => {
    dispatch(setError(null));
  }, [dispatch]);

  useEffect(() => {
    if (isAuthenticated && userData && !isModal) {
      const fromLocation = location.state?.from;
      const defaultTarget = isAdminUser(userData) ? "/admin" : "/dashboard";
      const target =
        fromLocation && typeof fromLocation === "object"
          ? `${fromLocation.pathname || defaultTarget}${fromLocation.search || ""}`
          : fromLocation || defaultTarget;
      navigate(target, { replace: true });
    }
  }, [isAuthenticated, userData, isModal, navigate, location.state]);

  const pendingReferralCode = getStoredReferralCode();

  const handleGoogleAuth = async () => {
    if (signInInFlight.current) return;
    signInInFlight.current = true;
    try {
      await runSignIn();
    } finally {
      signInInFlight.current = false;
    }
  };

  const runSignIn = async () => {
    const referralCode = getStoredReferralCode();

    if (!isFirebaseConfigured || !auth || !provider) {
      try {
        dispatch(setError(null));
        dispatch(setLoading(true));
        const result = await api.post(
          "/api/auth/demo",
          referralCode ? { referralCode } : {},
        );
        clearStoredReferralCode();
        dispatch(setUserData(result.data));
        if (result.data?.referralBonusGranted) {
          toast.success("Welcome! You received +200 referral bonus credits.");
        }
      } catch (error) {
        // 403 here means the server has real Firebase credentials but this
        // build has no VITE_FIREBASE_* values, so it fell back to the demo.
        const message =
          error.response?.status === 403 && !error.response?.data?.message?.includes("deactivated")
            ? "Google sign-in is not configured in this build of the site. Please contact support."
            : getAuthErrorMessage(error);
        dispatch(setError(message));
        dispatch(setUserData(null));
      } finally {
        dispatch(setLoading(false));
      }
      return;
    }

    try {
      dispatch(setError(null));
      dispatch(setLoading(true));
      const response = await signInWithPopup(auth, provider);
      const firebaseUser = response.user;
      const idToken = await firebaseUser.getIdToken();
      const payload = referralCode ? { idToken, referralCode } : { idToken };
      const result = await api.post("/api/auth/google", payload);
      clearStoredReferralCode();
      dispatch(setUserData(result.data));
      if (result.data?.referralBonusGranted) {
        toast.success("Welcome! You received +200 referral bonus credits.");
      }
    } catch (error) {
      // Closing the popup is the user's own choice: no error banner
      dispatch(setError(isSilentCancel(error) ? null : getAuthErrorMessage(error)));
      dispatch(setUserData(null));
    } finally {
      dispatch(setLoading(false));
    }
  };

  if (isAuthenticated && userData) {
    return null;
  }

  const content = (
    <div className="space-y-6">
      <div className="flex items-center gap-2.5">
        <span className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] bg-foreground text-background shadow-[var(--shadow-sm)]">
          <Terminal className="size-4" aria-hidden="true" />
        </span>
        <span className="font-heading text-base font-semibold tracking-[-0.015em] text-foreground">
          {appConfig.brandName}
        </span>
      </div>

      <div className="space-y-2">
        <h1 className="font-heading text-2xl font-semibold tracking-[-0.022em] text-foreground">
          Sign in to continue
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Sign in to start a mock interview, keep your history and read your reports.
        </p>
      </div>

      {pendingReferralCode && (
        <Alert role="status">
          <Gift className="size-4 text-primary" aria-hidden="true" />
          <AlertDescription>
            Referral link applied — new accounts automatically receive{" "}
            <span className="font-semibold tabular-nums text-foreground">
              +200 bonus credits
            </span>
            .
          </AlertDescription>
        </Alert>
      )}

      {authError && (
        <Alert variant="destructive" role="alert">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertDescription>{authError}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <div
          role="status"
          className="flex items-center justify-center gap-3 rounded-[var(--radius-sm)] border border-border bg-[var(--surface-grouped)] py-3.5 text-sm text-muted-foreground"
        >
          <Spinner className="size-4 text-primary" />
          <span>Signing you in…</span>
        </div>
      ) : (
        <Button
          type="button"
          size="lg"
          onClick={handleGoogleAuth}
          aria-label={isFirebaseConfigured ? "Continue with Google" : "Continue with Demo Account"}
          // Explicit colours: the themed button text can resolve to white on white
          // on mobile. Dark text on a white surface stays readable in both themes.
          className="w-full border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-100 hover:text-zinc-900 focus-visible:ring-zinc-400/40 disabled:border-zinc-200 disabled:bg-zinc-100 disabled:text-zinc-500 dark:border-zinc-300 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-100 dark:hover:text-zinc-900 dark:disabled:bg-zinc-200 dark:disabled:text-zinc-600"
        >
          {isFirebaseConfigured ? (
            <FcGoogle className="size-4" aria-hidden="true" />
          ) : (
            <Sparkles className="size-4 text-zinc-900" aria-hidden="true" />
          )}
          {isFirebaseConfigured ? "Continue with Google" : "Continue with Demo Account"}
        </Button>
      )}
    </div>
  );

  if (isModal) {
    return content;
  }

  return (
    <div className="relative flex flex-1 items-center justify-center px-4 py-16 sm:px-6">
      <GrainBackground fixed />
      <div className="glass-surface relative z-10 w-full max-w-md rounded-[var(--radius-lg)] border border-border p-6 shadow-[var(--shadow-lg)] sm:p-8">
        {content}
      </div>
    </div>
  );
}

export default Auth;
