import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { Toaster } from "sonner";
import api, { ensureCsrfToken } from "./api";
import Home from "./pages/Home";
import NavBar from "./components/NavBar";
import Footer from "./components/Footer";
import { setUserData } from "./redux/userSlice";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import RouteSeo from "./components/RouteSeo.jsx";
import AdminRoute from "./components/AdminRoute.jsx";
import useActivityHeartbeat from "./hooks/useActivityHeartbeat.js";
import { captureReferralFromSearch } from "./utils/referral";
import { UiSounds } from "@/components/sound-toggle";
import { LoadingState } from "@/components/shared/StateBlocks";

const Auth = lazy(() => import("./pages/Auth"));
const InterviewPage = lazy(() => import("./pages/InterviewPage.jsx"));
const Dashboard = lazy(() => import("./pages/Dashboard.jsx"));
const InterviewHistory = lazy(() => import("./pages/InterviewHistory.jsx"));
const Profile = lazy(() => import("./pages/Profile.jsx"));
const AccountSettings = lazy(() => import("./pages/AccountSettings.jsx"));
const Referrals = lazy(() => import("./pages/Referrals.jsx"));
const ReportPage = lazy(() => import("./pages/ReportPage.jsx"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy.jsx"));
const TermsOfService = lazy(() => import("./pages/TermsOfService.jsx"));
const RefundPolicy = lazy(() => import("./pages/RefundPolicy.jsx"));
const NotFound = lazy(() => import("./pages/NotFound.jsx"));
const Connect = lazy(() => import("./pages/Connect.jsx"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard.jsx"));

function RouteFallback() {
  return (
    <div className="wrap py-16">
      <LoadingState label="Loading page…" />
    </div>
  );
}

function App() {
  const dispatch = useDispatch();
  const location = useLocation();
  const [sessionReady, setSessionReady] = useState(false);

  useActivityHeartbeat();

  useEffect(() => {
    captureReferralFromSearch(location.search);
  }, [location.search]);

  useEffect(() => {
    let active = true;
    const getUser = async () => {
      try {
        const [, sessionResult] = await Promise.all([
          ensureCsrfToken().catch(() => {}),
          api.get("/api/auth/session"),
        ]);
        if (!active) return;
        const data = sessionResult?.data;
        if (data?.authenticated && data?.user) {
          dispatch(setUserData(data.user));
        } else if (data?.canRefresh) {
          await api.post("/api/auth/refresh");
          if (!active) return;
          const result = await api.get("/api/user/current-user");
          if (!active) return;
          dispatch(setUserData(result.data));
        } else {
          dispatch(setUserData(null));
        }
      } catch {
        if (active) dispatch(setUserData(null));
      } finally {
        if (active) setSessionReady(true);
      }
    };

    getUser();
    return () => {
      active = false;
    };
  }, [dispatch]);

  return (
    <div className="min-h-screen bg-background text-foreground antialiased flex flex-col">
      <RouteSeo />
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
          <Suspense fallback={<RouteFallback />}>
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
          </Suspense>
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
      <div className="wrap py-16">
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
