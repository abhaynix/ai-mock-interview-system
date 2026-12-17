import { useEffect } from "react";
import { FcGoogle } from "react-icons/fc";
import { AlertCircle, Gift, Sparkles } from "lucide-react";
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

  useEffect(() => {
    dispatch(setError(null));
  }, [dispatch]);

  useEffect(() => {
    if (isAuthenticated && userData && !isModal) {
      const fromLocation = location.state?.from;
      const defaultTarget = isAdminUser(userData) ? "/admin" : "/";
      const target =
        fromLocation && typeof fromLocation === "object"
          ? `${fromLocation.pathname || defaultTarget}${fromLocation.search || ""}`
          : fromLocation || defaultTarget;
      navigate(target, { replace: true });
    }
  }, [isAuthenticated, userData, isModal, navigate, location.state]);

  const pendingReferralCode = getStoredReferralCode();

  const handleGoogleAuth = async () => {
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
        const message =
          error.response?.data?.message ||
          "Demo sign-in failed. Please try again.";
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
      const message =
        error.response?.data?.message ||
        (error.code === "auth/popup-closed-by-user"
          ? "Sign-in popup was closed before completing authentication."
          : error.message) ||
        "Google sign-in failed. Please try again.";
      dispatch(setError(message));
      dispatch(setUserData(null));
    } finally {
      dispatch(setLoading(false));
    }
  };

  if (isAuthenticated && userData) {
    return null;
  }

  const content = (
    <div className="auth-panel space-y-6">
      <div className="flex items-center gap-2.5">
        <span className="app-brand-mark" aria-hidden="true">
          {appConfig.brandName.slice(0, 1)}
        </span>
        <span className="font-heading text-base font-semibold tracking-[-0.015em] text-foreground">
          {appConfig.brandName}
        </span>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-primary">Account access</p>
        <h1 className="font-heading text-2xl font-semibold tracking-[-0.022em] text-foreground">
          Sign in to continue
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Start AI-powered mock interviews, track your progress, and review detailed performance
          reports.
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
          className="w-full"
        >
          {isFirebaseConfigured ? (
            <FcGoogle className="size-4" aria-hidden="true" />
          ) : (
            <Sparkles className="size-4" aria-hidden="true" />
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
    <div className="auth-page flex-1">
      <div className="auth-layout">
        <section className="auth-editorial">
          <div className="auth-editorial__mark" aria-hidden="true">
            {appConfig.brandName.slice(0, 1)}
          </div>
          <p className="landing-eyebrow">Interview practice</p>
          <h1>Prepare with your own experience.</h1>
          <p>
            Sign in to set up interviews, revisit feedback, and keep your
            reports in one place.
          </p>
        </section>
        <div className="auth-panel-wrap">{content}</div>
      </div>
    </div>
  );
}

export default Auth;
