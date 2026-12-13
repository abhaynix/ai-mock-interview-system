import React, { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { motion } from "motion/react";
import { selectUser, setUserData } from "../redux/userSlice";
import { FaUserAstronaut } from "react-icons/fa";
import { BsRobot, BsCoin } from "react-icons/bs";
import { HiOutlineLogout } from "react-icons/hi";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import AuthModel from "./AuthModel";
import { serverUrl as ServerUrl } from "../config";

function NavBar() {
  const userData = useSelector(selectUser);
  const [showCreditsPopup, setShowCreditsPopup] = useState(false);
  const [showUserPopup, setShowUserPopup] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const navigate = useNavigate();
  const dispatch = useDispatch();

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
      await axios.post(ServerUrl + "/api/auth/logout", {}, { withCredentials: true });
      dispatch(setUserData(null));
      setShowCreditsPopup(false);
      setShowUserPopup(false);
      navigate("/auth");
    } catch (error) {
      console.error("Error during logout:", error);
    }
  };

  return (
    <div className='bg-[#f3f3f3] flex justify-center px-4 pt-6'>
      <motion.div
        initial={{ opacity: 0, y: -40 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="w-full max-w-6xl bg-white rounded-[24px] shadow-sm border border-gray-200
        px-4 sm:px-8 py-4 flex items-center relative justify-between"
      >
        <button
          onClick={() => navigate("/")}
          aria-label="InterviewIQ.AI - Go to home page"
          className="flex items-center gap-3 rounded-xl p-1.5 min-h-11 hover:bg-gray-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
        >
          <div className="bg-black text-white p-2 rounded-lg">
            <BsRobot size={18} aria-hidden="true" />
          </div>
          <span className="font-semibold hidden md:block text-lg text-gray-900">
            InterviewIQ.AI
          </span>
        </button>

        <div className="flex items-center gap-3 sm:gap-6 relative">
          <div className="relative" ref={creditsRef}>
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
              aria-label={userData ? `Credits: ${userData?.credits || 0}. Click to view details.` : "Sign in to view credits"}
              aria-expanded={showCreditsPopup}
              aria-haspopup="true"
              className="flex items-center gap-2 min-h-11 bg-gray-100 px-4 py-2 rounded-full text-md tabular-nums hover:bg-gray-200 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <BsCoin size={20} aria-hidden="true" />
              {userData?.credits || 0}
            </button>
            {showCreditsPopup && (
              <div className="absolute right-0 mt-3 w-64 bg-white shadow-xl border border-gray-200
                rounded-2xl p-5 z-50">
                <p className="text-sm text-gray-600 mb-4">
                  Need more credits? You can purchase additional credits to continue your AI-powered mock interviews and unlock detailed performance insights.
                </p>
                <button
                  onClick={() => navigate("/pricing")}
                  className="w-full min-h-11 bg-black text-white py-2 rounded-lg text-sm hover:bg-gray-800 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-emerald-500"
                >
                  Buy More Credits
                </button>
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
              aria-label={userData ? `User menu for ${userData?.name || "anonymous"}` : "Sign in"}
              aria-expanded={showUserPopup}
              aria-haspopup="true"
              className="w-11 h-11 rounded-full flex items-center justify-center overflow-hidden
              font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-emerald-500"
            >
              {userData?.picture ? (
                <img src={userData.picture} alt="" className="w-full h-full object-cover" />
              ) : (
                <span className="w-full h-full bg-black text-white flex items-center justify-center rounded-full">
                  {userData?.name ? userData.name.slice(0, 1).toUpperCase() : <FaUserAstronaut size={18} />}
                </span>
              )}
            </button>
            {showUserPopup && (
              <div className="absolute right-0 mt-3 w-48 bg-white shadow-xl border border-gray-200
                rounded-xl p-4 z-50">
                <p className="text-md text-gray-800 font-medium mb-2">
                  {userData?.name || "User"}
                </p>
                <button
                  onClick={() => navigate("/history")}
                  className="w-full min-h-11 text-left text-sm py-2 px-2.5 rounded-lg text-gray-600 hover:text-emerald-600 hover:bg-emerald-50 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                  Interview History
                </button>
                <button
                  onClick={handleLogout}
                  className="w-full min-h-11 text-left text-sm py-2 px-2.5 flex items-center gap-2 text-red-500 hover:text-red-600 hover:bg-red-50/50 rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 mt-1"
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

    </div>
  );
}

export default NavBar;