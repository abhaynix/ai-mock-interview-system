import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import api from "../api";
import { selectIsAuthenticated } from "../redux/userSlice";
import { deriveActivityFromRoute } from "../utils/adminFormat";

const HEARTBEAT_INTERVAL_MS = 25_000;
const IDLE_THRESHOLD_MS = 60_000;

export function useActivityHeartbeat() {
  const isAuthenticated = useSelector(selectIsAuthenticated);
  const location = useLocation();
  const lastInteractionRef = useRef(0);
  const isIdleRef = useRef(false);
  const pathRef = useRef(location.pathname);
  const sendHeartbeatRef = useRef(null);

  useEffect(() => {
    if (!isAuthenticated) {
      sendHeartbeatRef.current = null;
      return undefined;
    }

    let cancelled = false;
    lastInteractionRef.current = Date.now();

    const resolveState = (forceIdle = false) => {
      if (forceIdle || document.visibilityState === "hidden") {
        return "idle";
      }
      if (Date.now() - lastInteractionRef.current >= IDLE_THRESHOLD_MS) {
        return "idle";
      }
      let hasActiveInterview = false;
      try {
        hasActiveInterview = Boolean(sessionStorage.getItem("activeInterviewId"));
      } catch {
        hasActiveInterview = false;
      }
      return deriveActivityFromRoute(pathRef.current, hasActiveInterview);
    };

    const sendHeartbeat = (forceIdle = false) => {
      if (cancelled) return;
      const state = resolveState(forceIdle);
      isIdleRef.current = state === "idle";
      api
        .post("/api/user/activity", {
          state,
          path: pathRef.current || "/",
        })
        .catch(() => {
          // Heartbeat is best-effort telemetry; silently ignore transient failures
        });
    };

    sendHeartbeatRef.current = sendHeartbeat;

    const markActive = () => {
      lastInteractionRef.current = Date.now();
      if (isIdleRef.current && document.visibilityState === "visible") {
        isIdleRef.current = false;
        sendHeartbeat(false);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        sendHeartbeat(true);
      } else {
        lastInteractionRef.current = Date.now();
        sendHeartbeat(false);
      }
    };

    // Send an immediate heartbeat on sign-in
    sendHeartbeat(false);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        sendHeartbeat(false);
      }
    }, HEARTBEAT_INTERVAL_MS);

    const activityEvents = ["pointerdown", "keydown", "scroll", "touchstart"];
    for (const evt of activityEvents) {
      window.addEventListener(evt, markActive, { passive: true });
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      cancelled = true;
      sendHeartbeatRef.current = null;
      window.clearInterval(intervalId);
      for (const evt of activityEvents) {
        window.removeEventListener(evt, markActive);
      }
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (pathRef.current === location.pathname) return;
    pathRef.current = location.pathname;
    if (isAuthenticated && sendHeartbeatRef.current) {
      sendHeartbeatRef.current(false);
    }
  }, [isAuthenticated, location.pathname]);
}

export default useActivityHeartbeat;
