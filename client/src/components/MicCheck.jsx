import { useEffect, useRef, useState } from "react";

const TEST_DURATION_MS = 4000;
// RMS level above which we treat the input as real sound rather than noise
const HEARD_LEVEL = 0.02;

const MESSAGES = {
  testing: "Listening... say a few words.",
  heard: "Your microphone is working.",
  silent: "Microphone connected, but no sound was detected. Check your input device.",
  failed: "Could not access the microphone. You can still type your answers.",
};

// Voice pre-check shown before credits are spent. Never blocks starting.
function MicCheck() {
  const [supported] = useState(
    () =>
      window.isSecureContext !== false &&
      Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
  );
  const [permission, setPermission] = useState("unknown");
  const [status, setStatus] = useState("idle");
  const cleanupRef = useRef(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    let permissionStatus;
    let cancelled = false;
    const sync = () => setPermission(permissionStatus.state);

    // Firefox and older Safari reject the "microphone" name; stay "unknown"
    navigator.permissions
      ?.query({ name: "microphone" })
      .then((result) => {
        if (cancelled) return;
        permissionStatus = result;
        sync();
        permissionStatus.addEventListener("change", sync);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      permissionStatus?.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cleanupRef.current?.();
    };
  }, []);

  const testMic = async () => {
    setStatus("testing");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const stopStream = () => stream.getTracks().forEach((track) => track.stop());
      if (!mountedRef.current) {
        stopStream();
        return;
      }

      let context;
      let timer;
      cleanupRef.current = () => {
        clearInterval(timer);
        stopStream();
        context?.close().catch(() => {});
        cleanupRef.current = null;
      };

      context = new (window.AudioContext || window.webkitAudioContext)();
      await context.resume();
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const startedAt = Date.now();

      timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
        const heard = rms > HEARD_LEVEL;
        if (heard || Date.now() - startedAt >= TEST_DURATION_MS) {
          cleanupRef.current?.();
          setStatus(heard ? "heard" : "silent");
        }
      }, 100);
    } catch (error) {
      console.warn("Microphone test failed:", error);
      cleanupRef.current?.();
      if (mountedRef.current) setStatus("failed");
    }
  };

  if (!supported) {
    return (
      <p role="status" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
        Voice input isn't supported in this browser—you can still type your answers
      </p>
    );
  }

  const blocked = permission === "denied";
  const message = blocked
    ? "Microphone access is blocked. Allow it in your browser settings, or type your answers."
    : MESSAGES[status] || "Voice input is available. Test your mic before you start.";

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 px-4 py-2">
      <p role="status" className="min-w-0 flex-1 text-sm text-gray-600">
        {message}
      </p>
      {!blocked && navigator.mediaDevices?.getUserMedia && (
        <button
          type="button"
          onClick={testMic}
          disabled={status === "testing"}
          className="min-h-11 px-4 rounded-lg border border-emerald-500 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
        >
          {status === "testing" ? "Testing..." : "Test Mic"}
        </button>
      )}
    </div>
  );
}

export default MicCheck;
