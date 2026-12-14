import { useEffect } from "react";
import { BsRobot } from "react-icons/bs";
import { IoSparkles } from "react-icons/io5";
import { FcGoogle } from "react-icons/fc";
import { motion } from "motion/react";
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
      const target =
        fromLocation && typeof fromLocation === "object"
          ? `${fromLocation.pathname || "/"}${fromLocation.search || ""}`
          : fromLocation || "/";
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

  if (loading) {
    return (
      <div
        className={
          isModal
            ? "mx-auto w-full max-w-md px-6 py-14 rounded-3xl shadow-lg bg-white dark:bg-gray-900 flex flex-col items-center justify-center gap-3"
            : "min-h-screen bg-[#f3f3f3] dark:bg-gray-950 flex flex-col items-center justify-center gap-3"
        }
      >
        <div className="w-8 h-8 border-2 border-gray-300 dark:border-gray-600 border-t-black rounded-full animate-spin" />
        <p className="text-sm text-gray-500 dark:text-gray-400">Signing you in…</p>
      </div>
    );
  }

  if (isAuthenticated && userData) {
    return null;
  }

  return (
    <div
      className={`w-full ${!isModal ? "min-h-screen bg-[#f3f3f3] dark:bg-gray-950 flex items-center justify-center px-6 py-20" : ""}`}
    >
      <motion.div
        initial={{ opacity: 0, y: -40 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        role={isModal ? "dialog" : undefined}
        aria-modal={isModal ? true : undefined}
        aria-labelledby="auth-title"
        className={`mx-auto w-full ${isModal ? "max-w-md px-6 py-8 sm:p-8 rounded-3xl shadow-lg bg-white dark:bg-gray-900" : "max-w-2xl px-6 py-10 sm:p-12 rounded-3xl shadow-lg bg-white dark:bg-gray-900"}`}
      >
        <div className="flex items-center justify-center gap-3 mb-8">
          <div className="bg-black dark:bg-gray-700 text-white p-2 rounded-lg">
            <BsRobot size={18} />
          </div>
          <h2 id="auth-title" className="font-semibold text-lg tracking-tight">
            {appConfig.name}
          </h2>
        </div>

        <h1 className="text-2xl md:text-3xl font-semibold text-center leading-snug tracking-tight mb-5">
          Continue with
          <span className="ml-1 bg-green-100 dark:bg-emerald-900/40 text-green-600 px-3 py-1 rounded-full inline-flex items-center gap-2 align-middle font-medium">
            AI Smart Interview <IoSparkles size={16} />
          </span>
        </h1>

        <p className="text-gray-500 dark:text-gray-400 text-center text-sm md:text-base leading-relaxed mb-8 max-w-md mx-auto">
          Sign in to start AI-powered mock interviews, track your progress, and
          unlock detailed performance insights.
        </p>

        {pendingReferralCode && (
          <div
            role="status"
            className="mb-5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300 text-center"
          >
            Referral link applied — new accounts automatically receive{" "}
            <span className="font-semibold tabular-nums">+200 bonus credits</span>.
          </div>
        )}

        {authError && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-700 dark:text-red-400 text-center"
          >
            {authError}
          </div>
        )}

        <motion.button
          type="button"
          onClick={handleGoogleAuth}
          whileHover={{ opacity: 0.9, scale: 1.03 }}
          whileTap={{ scale: 0.98 }}
          aria-label={isFirebaseConfigured ? "Continue with Google" : "Continue with Demo Account"}
          className="w-full flex items-center justify-center gap-3 py-3 bg-black dark:bg-gray-700 text-white rounded-full shadow-md font-medium select-none transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
        >
          {isFirebaseConfigured ? <FcGoogle size={20} /> : <IoSparkles size={18} />}
          {isFirebaseConfigured ? "Continue with Google" : "Continue with Demo Account"}
        </motion.button>
      </motion.div>
    </div>
  );
}

export default Auth;
