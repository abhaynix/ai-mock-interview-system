import React, { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { motion } from "motion/react";
import { selectUser, setUserData } from "../redux/userSlice";
import { FaUserAstronaut, FaSun, FaMoon } from "react-icons/fa";
import { BsRobot, BsCoin } from "react-icons/bs";
import { HiOutlineLogout } from "react-icons/hi";
import { Link, useLocation, useNavigate } from "react-router-dom";
import api from "../api";
import AuthModel from "./AuthModel";
import BuyCreditsModal from "./BuyCreditsModal";

function NavBar() {
  const userData = useSelector(selectUser);
  const [showCreditsPopup, setShowCreditsPopup] = useState(false);
  const [showUserPopup, setShowUserPopup] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [showBuyCredits, setShowBuyCredits] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();

  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );

  const toggleTheme = () => {
    const next = !isDark;
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("theme", next ? "dark" : "light");
    } catch {
      /* storage blocked: the choice just won't persist */
    }
    setIsDark(next);
  };

  const creditsRef = React.useRef(null);
  const userMenuRef = React.useRef(null);

  React.useEffect(() => {
    function handleClickOutside(event) {
      if (creditsRef.current && !creditsRef.current.contains(event.target)) {
        setShowCreditsPopup(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setShowUserPopup(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setShowCreditsPopup(false);
        setShowUserPopup(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleLogout = async () => {
    try {
      await api.post("/api/auth/logout");
    } catch (error) {
      console.error("Error during logout:", error);
    } finally {
      sessionStorage.removeItem("activeInterviewId");
      dispatch(setUserData(null));
      setShowCreditsPopup(false);
      setShowUserPopup(false);
      navigate("/auth");
    }
  };

  const navLinkClass = (path) =>
    `text-sm font-medium px-3 py-1.5 rounded-full transition-colors ${
      location.pathname === path
        ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400"
        : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800"
    }`;

  return (
    <div className="bg-[#f3f3f3] dark:bg-gray-950 flex justify-center px-4 pt-6">
      <motion.div
        initial={{ opacity: 0, y: -40 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="w-full max-w-6xl bg-white dark:bg-gray-900 rounded-[24px] shadow-sm border border-gray-200 dark:border-gray-700 px-4 sm:px-8 py-4 flex items-center relative justify-between"
      >
        <button
          onClick={() => navigate("/")}
          aria-label="InterviewIQ.AI - Go to home page"
          className="flex items-center gap-3 rounded-xl p-1.5 min-h-11 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
        >
          <div className="bg-black dark:bg-gray-700 text-white p-2 rounded-lg">
            <BsRobot size={18} aria-hidden="true" />
          </div>
          <span className="font-semibold hidden md:block text-lg text-gray-900 dark:text-gray-100">
            InterviewIQ.AI
          </span>
        </button>

        {userData && (
          <nav aria-label="Primary" className="hidden md:flex items-center gap-2">
            <Link to="/dashboard" className={navLinkClass("/dashboard")}>
              Dashboard
            </Link>
            <Link to="/interview" className={navLinkClass("/interview")}>
              Interview
            </Link>
            <Link to="/history" className={navLinkClass("/history")}>
              History
            </Link>
          </nav>
        )}

        <div className="flex items-center gap-2 sm:gap-4 relative">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
            aria-pressed={isDark}
            className="flex h-11 w-11 items-center justify-center rounded-full text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
          >
            {isDark ? <FaSun size={18} aria-hidden="true" /> : <FaMoon size={18} aria-hidden="true" />}
          </button>
          <div className="relative flex items-center gap-2" ref={creditsRef}>
            <button
              onClick={() => {
                if (!userData) {
                  setShowAuth(true);
                  return;
                }
                setShowCreditsPopup(!showCreditsPopup);
                setShowUserPopup(false);
              }}
              type="button"
              aria-label={
                userData
                  ? `Credits: ${userData?.credits ?? 0}. Click to view details.`
                  : "Sign in to view credits"
              }
              aria-expanded={showCreditsPopup}
              aria-haspopup="true"
              className="flex items-center gap-2 min-h-11 bg-gray-100 dark:bg-gray-800 px-3.5 sm:px-4 py-2 rounded-full text-sm sm:text-md tabular-nums text-gray-900 dark:text-gray-100 hover:bg-gray-200 dark:hover:bg-gray-700 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer whitespace-nowrap shrink-0"
            >
              <BsCoin size={18} aria-hidden="true" />
              <span>{userData?.credits ?? 0}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowCreditsPopup(false);
                setShowUserPopup(false);
                if (!userData) {
                  setShowAuth(true);
                  return;
                }
                setShowBuyCredits(true);
              }}
              className="hidden sm:inline-flex items-center justify-center min-h-11 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900"
            >
              Buy Credits
            </button>
            {showCreditsPopup && (
              <div className="absolute right-0 top-full mt-3 w-64 bg-white dark:bg-gray-900 shadow-xl border border-gray-200 dark:border-gray-700 rounded-2xl p-5 z-50">
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-1 tabular-nums">
                  Available Credits: {userData?.credits ?? 0}
                </p>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                  Each AI mock interview session uses 50 credits. Top up anytime with a one-time credit pack.
                </p>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreditsPopup(false);
                      setShowBuyCredits(true);
                    }}
                    className="w-full min-h-11 bg-emerald-600 hover:bg-emerald-700 text-white py-2 rounded-lg text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-emerald-500 cursor-pointer"
                  >
                    Buy Credits
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreditsPopup(false);
                      navigate("/dashboard");
                    }}
                    className="w-full min-h-11 bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100 py-2 rounded-lg text-sm hover:bg-gray-200 dark:hover:bg-gray-700 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-emerald-500 cursor-pointer"
                  >
                    Open Dashboard
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="relative" ref={userMenuRef}>
            <button
              onClick={() => {
                if (!userData) {
                  setShowAuth(true);
                  return;
                }
                setShowUserPopup(!showUserPopup);
                setShowCreditsPopup(false);
              }}
              aria-label={userData ? `User menu for ${userData?.name || "user"}` : "Sign in"}
              aria-expanded={showUserPopup}
              aria-haspopup="true"
              className="w-11 h-11 rounded-full flex items-center justify-center overflow-hidden font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-emerald-500 cursor-pointer"
            >
              {userData?.picture ? (
                <img src={userData.picture} alt="" className="w-full h-full object-cover" />
              ) : (
                <span className="w-full h-full bg-black dark:bg-gray-700 text-white flex items-center justify-center rounded-full">
                  {userData?.name ? userData.name.slice(0, 1).toUpperCase() : <FaUserAstronaut size={18} />}
                </span>
              )}
            </button>
            {showUserPopup && (
              <div className="absolute right-0 mt-3 w-48 bg-white dark:bg-gray-900 shadow-xl border border-gray-200 dark:border-gray-700 rounded-xl p-4 z-50">
                <p className="text-md text-gray-800 dark:text-gray-100 font-medium mb-2 truncate">
                  {userData?.name || "User"}
                </p>
                <button
                  onClick={() => {
                    setShowUserPopup(false);
                    navigate("/dashboard");
                  }}
                  className="w-full min-h-11 text-left text-sm py-2 px-2.5 rounded-lg text-gray-600 dark:text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer"
                >
                  Dashboard
                </button>
                <button
                  onClick={() => {
                    setShowUserPopup(false);
                    navigate("/interview");
                  }}
                  className="w-full min-h-11 text-left text-sm py-2 px-2.5 rounded-lg text-gray-600 dark:text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer"
                >
                  Start Interview
                </button>
                <button
                  onClick={() => {
                    setShowUserPopup(false);
                    navigate("/profile");
                  }}
                  className="w-full min-h-11 text-left text-sm py-2 px-2.5 rounded-lg text-gray-600 dark:text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer"
                >
                  Profile
                </button>
                <button
                  onClick={() => {
                    setShowUserPopup(false);
                    navigate("/settings");
                  }}
                  className="w-full min-h-11 text-left text-sm py-2 px-2.5 rounded-lg text-gray-600 dark:text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
                >
                  Account Settings
                </button>
                <button
                  onClick={() => {
                    setShowUserPopup(false);
                    navigate("/history");
                  }}
                  className="w-full min-h-11 text-left text-sm py-2 px-2.5 rounded-lg text-gray-600 dark:text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
                >
                  Interview History
                </button>
                <button
                  onClick={handleLogout}
                  className="w-full min-h-11 text-left text-sm py-2 px-2.5 flex items-center gap-2 text-red-500 dark:text-red-400 hover:text-red-600 hover:bg-red-50/50 dark:hover:bg-red-950/30 rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 mt-1 cursor-pointer"
                >
                  <HiOutlineLogout size={16} aria-hidden="true" />
                  Logout
                </button>
              </div>
            )}
          </div>
        </div>
      </motion.div>

      {showAuth && <AuthModel onClose={() => setShowAuth(false)} />}
      {showBuyCredits && <BuyCreditsModal onClose={() => setShowBuyCredits(false)} />}
    </div>
  );
}

export default NavBar;
