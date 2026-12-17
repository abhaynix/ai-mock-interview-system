import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { Toaster } from "sonner";
import api, { ensureCsrfToken } from "./api";
import Home from "./pages/Home";
import Auth from "./pages/Auth";
import NavBar from "./components/NavBar";
import Footer from "./components/Footer";
import { setUserData } from "./redux/userSlice";
import InterviewPage from "./pages/InterviewPage.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import InterviewHistory from "./pages/InterviewHistory.jsx";
import Profile from "./pages/Profile.jsx";
import AccountSettings from "./pages/AccountSettings.jsx";
import Referrals from "./pages/Referrals.jsx";
import ReportPage from "./pages/ReportPage.jsx";
import PrivacyPolicy from "./pages/PrivacyPolicy.jsx";
import TermsOfService from "./pages/TermsOfService.jsx";
import RefundPolicy from "./pages/RefundPolicy.jsx";
import NotFound from "./pages/NotFound.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import Connect from "./pages/Connect.jsx";
import AdminDashboard from "./pages/AdminDashboard.jsx";
import AdminRoute from "./components/AdminRoute.jsx";
import useActivityHeartbeat from "./hooks/useActivityHeartbeat.js";
import { captureReferralFromSearch } from "./utils/referral";
import { UiSounds } from "@/components/sound-toggle";
import { LoadingState } from "@/components/shared/StateBlocks";

function App() {
  const dispatch = useDispatch();
  const location = useLocation();
  const [sessionReady, setSessionReady] = useState(false);

  useActivityHeartbeat();

  useEffect(() => {
    captureReferralFromSearch(location.search);
  }, [location.search]);

  useEffect(() => {
    const getUser = async () => {
      await ensureCsrfToken().catch(() => {});
      try {
        const { data } = await api.get("/api/auth/session");
        if (data?.authenticated && data?.user) {
          dispatch(setUserData(data.user));
        } else if (data?.canRefresh) {
          await api.post("/api/auth/refresh");
          const result = await api.get("/api/user/current-user");
          dispatch(setUserData(result.data));
        } else {
          dispatch(setUserData(null));
        }
      } catch {
        dispatch(setUserData(null));
      } finally {
        setSessionReady(true);
      }
    };

    getUser();
  }, [dispatch]);

  return (
    <div className="min-h-screen bg-background text-foreground antialiased flex flex-col">
      <UiSounds />
      <Toaster
        position="top-center"
        toastOptions={{
          className:
            "glass-surface rounded-[var(--radius-md)] border border-border text-foreground font-sans shadow-[var(--shadow-md)]",
        }}
      />
      <NavBar />
      <main className="flex-1 flex flex-col">
        <ErrorBoundary resetKey={location.pathname}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/privacy-policy" element={<PrivacyPolicy />} />
            <Route path="/terms-of-service" element={<TermsOfService />} />
            <Route path="/refund-policy" element={<RefundPolicy />} />
            <Route path="/connect" element={<Connect />} />
            <Route
              path="/privacy"
              element={<Navigate to="/privacy-policy" replace />}
            />
            <Route
              path="/terms"
              element={<Navigate to="/terms-of-service" replace />}
            />
            <Route
              path="/contact"
              element={<Navigate to="/connect" replace />}
            />
            <Route
              path="/interview"
              element={
                <Protected sessionReady={sessionReady}>
                  <InterviewPage />
                </Protected>
              }
            />
            <Route
              path="/dashboard"
              element={
                <Protected sessionReady={sessionReady}>
                  <Dashboard />
                </Protected>
              }
            />
            <Route
              path="/history"
              element={
                <Protected sessionReady={sessionReady}>
                  <InterviewHistory />
                </Protected>
              }
            />
            <Route
              path="/profile"
              element={
                <Protected sessionReady={sessionReady}>
                  <Profile />
                </Protected>
              }
            />
            <Route
              path="/settings"
              element={
                <Protected sessionReady={sessionReady}>
                  <AccountSettings />
                </Protected>
              }
            />
            {/* Not wrapped in Protected: the page waits for auth itself and shows a sign-in card. */}
            <Route path="/referrals" element={<Referrals sessionReady={sessionReady} />} />
            <Route
              path="/report/:id"
              element={
                <Protected sessionReady={sessionReady}>
                  <ReportPage />
                </Protected>
              }
            />
            <Route
              path="/admin"
              element={
                <AdminRoute sessionReady={sessionReady}>
                  <AdminDashboard />
                </AdminRoute>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </ErrorBoundary>
      </main>
      <Footer />
    </div>
  );
}

function Protected({ sessionReady, children }) {
  const location = useLocation();
  const authenticated = useSelector((state) => state.user.isAuthenticated);
  if (!sessionReady) {
    return (
      <div className="mx-auto w-full max-w-5xl px-5 py-16">
        <LoadingState label="Restoring your session…" />
      </div>
    );
  }
  return authenticated ? (
    children
  ) : (
    <Navigate to="/auth" replace state={{ from: location }} />
  );
}

export default App;
