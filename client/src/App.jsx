import { useEffect, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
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
import ReportPage from "./pages/ReportPage.jsx";
import PrivacyPolicy from "./pages/PrivacyPolicy.jsx";
import TermsOfService from "./pages/TermsOfService.jsx";
import RefundPolicy from "./pages/RefundPolicy.jsx";
import Connect from "./pages/Connect.jsx";
import { captureReferralFromSearch } from "./utils/referral";

function App() {
  const dispatch = useDispatch();
  const location = useLocation();
  const [sessionReady, setSessionReady] = useState(false);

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
    <div className="min-h-screen bg-[#f3f3f3] dark:bg-gray-950 text-gray-900 dark:text-gray-100 antialiased flex flex-col">
      <Toaster position="top-center" richColors />
      <NavBar />
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/privacy-policy" element={<PrivacyPolicy />} />
          <Route path="/terms-of-service" element={<TermsOfService />} />
          <Route path="/refund-policy" element={<RefundPolicy />} />
          <Route path="/connect" element={<Connect />} />
          <Route path="/privacy" element={<Navigate to="/privacy-policy" replace />} />
          <Route path="/terms" element={<Navigate to="/terms-of-service" replace />} />
          <Route path="/contact" element={<Navigate to="/connect" replace />} />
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
          <Route
            path="/report/:id"
            element={
              <Protected sessionReady={sessionReady}>
                <ReportPage />
              </Protected>
            }
          />
          <Route
            path="*"
            element={
              <div className="mx-auto max-w-xl px-6 py-20 text-center">
                <h1 className="text-3xl font-semibold text-gray-900 dark:text-gray-100">404 - Page Not Found</h1>
                <p className="mt-3 text-gray-600 dark:text-gray-400">
                  The page you are looking for does not exist or has been moved.
                </p>
                <Link
                  to="/"
                  className="mt-6 inline-block rounded-full bg-black dark:bg-gray-700 px-6 py-2.5 text-sm font-medium text-white hover:opacity-90 transition"
                >
                  Return Home
                </Link>
              </div>
            }
          />
        </Routes>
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
      <div className="mx-auto max-w-5xl px-5 py-20 text-center text-gray-600 dark:text-gray-400">
        Restoring your session…
      </div>
    );
  }
  return authenticated ? children : <Navigate to="/auth" replace state={{ from: location }} />;
}

export default App;
