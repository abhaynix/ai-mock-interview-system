import { useCallback, useEffect, useRef, useState } from "react";
import femaleVideo from "../assets/Videos/female-ai.mp4?url";
import maleVideo from "../assets/Videos/male-ai.mp4?url";
import Timer from "./Timer.jsx";
import { motion } from "motion/react";
import { FaMicrophone, FaMicrophoneSlash, FaVolumeMute, FaVolumeUp } from "react-icons/fa";
import { ImSpinner2 } from "react-icons/im";
import api from "../api";
import { BsArrowRight } from "react-icons/bs";
import { Toaster, toast } from "sonner";

const DIFFICULTY_STYLES = {
  easy: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800",
  medium: "bg-amber-50 dark:bg-amber-950/30 text-amber-700 border-amber-200 dark:border-amber-800",
  hard: "bg-rose-50 text-rose-700 border-rose-200",
};

// Standard constructor first, WebKit-prefixed one as the fallback (Chrome,
// Edge and Safari). Firefox has neither, so voice input is simply unavailable.
// Browsers only expose speech recognition in a secure context (HTTPS or
// localhost); on plain HTTP it silently fails, so treat that as unsupported.
const getSpeechRecognition = () => {
  if (typeof window === "undefined") return null;
  if (window.isSecureContext === false) return null;

  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
};

// Why voice input is unavailable, phrased for the candidate (who can always
// fall back to typing in the answer box).
const getVoiceUnavailableMessage = () =>
  typeof window !== "undefined" && window.isSecureContext === false
    ? "Voice input needs a secure (HTTPS) connection, so it isn't available here. You can type your answer in the box."
    : "Voice input isn't available in this browser. You can type your answer in the box.";

// Errors after which retrying would only loop: the user (or browser) has said no
const FATAL_RECOGNITION_ERRORS = [
  "not-allowed",
  "service-not-allowed",
  "audio-capture",
];
const MAX_NETWORK_ERRORS = 3;
const RESTART_DELAY_MS = 150;
const VOICE_TOAST_ID = "voice-input";

// Mirrors the server's limit on /api/interview/submit-answer
const MAX_ANSWER_LENGTH = 5000;
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2";

// Join two pieces of text with exactly one space between them
const joinText = (base, addition) => {
  const text = (addition || "").trim();
  if (!text) return base;
  if (!base) return text;
  return /\s$/.test(base) ? `${base}${text}` : `${base} ${text}`;
};

function Step2Interview({ interviewData = null, onFinish = null, initialIndex = 0 }) {
  const questions = interviewData?.questions || [];
  const interviewId = interviewData?.interviewId || interviewData?._id;
  const userName = interviewData?.userName;
  const totalQuestions = questions.length || 5;
  const safeInitialIndex = Math.min(Math.max(0, initialIndex), Math.max(0, questions.length - 1));

  const [isListening, setIsListening] = useState(false);
  const [answer, setAnswer] = useState("");
  // Words still being recognised. Kept apart from `answer` so the candidate's
  // manual edits in the textarea are never overwritten by a late result.
  const [interimTranscript, setInterimTranscript] = useState("");
  const [evaluation, setEvaluation] = useState(null);
  const [isIntroPhase, setIsIntroPhase] = useState(safeInitialIndex === 0);
  const [isMicOn, setIsMicOn] = useState(() => Boolean(getSpeechRecognition()));
  const [micPermissionError, setMicPermissionError] = useState("");
  const [isAIPlaying, setIsAIPlaying] = useState(false);
  const [isVoiceMuted, setIsVoiceMuted] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(safeInitialIndex);
  const [selectedVoice, setSelectedVoice] = useState(null);
  const [voicesReady, setVoicesReady] = useState(
    () => typeof window === "undefined" || !window.speechSynthesis,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState("");
  const [finishError, setFinishError] = useState("");
  const [voiceGender, setVoiceGender] = useState("female");
  const [subtitle, setSubtitle] = useState("");
  const [isAnswerPhase, setIsAnswerPhase] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [timeLeft, setTimeLeft] = useState(
    questions[safeInitialIndex]?.timeLimit || 60,
  );
  const [isAdvancing, setIsAdvancing] = useState(false);
  const advanceLockRef = useRef(false);
  const [voiceSupported] = useState(() => Boolean(getSpeechRecognition()));

  const recognitionRef = useRef(null);
  const videoRef = useRef(null);
  const isAIPlayingRef = useRef(false);
  const isMicOnRef = useRef(Boolean(getSpeechRecognition()));
  const isVoiceMutedRef = useRef(false);
  const speechTokenRef = useRef(0);
  const suppressRestartRef = useRef(false);
  const answerRef = useRef("");
  const interimRef = useRef("");
  const isSubmittingRef = useRef(false);
  const evaluationRef = useRef(null);
  const restartTimerRef = useRef(null);
  const networkErrorsRef = useRef(0);
  // Set once an answer is submitted so a late final result from the closing
  // recognition session cannot append to (and duplicate) the sent answer.
  const ignoreResultsRef = useRef(false);
  const isAnswerPhaseRef = useRef(false);
  const voiceLockedRef = useRef(false);
  const submitLockRef = useRef(false);
  const timeLeftRef = useRef(timeLeft);

  useEffect(() => {
    timeLeftRef.current = timeLeft;
  }, [timeLeft]);

  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
    evaluationRef.current = evaluation;
  }, [isSubmitting, evaluation]);

  const currentQuestion = questions[currentIndex] || null;
  const speechRecognitionSupported = Boolean(getSpeechRecognition());
  const videoSource = voiceGender === "male" ? maleVideo : femaleVideo;

  // What the candidate sees: finalised text plus the words still being spoken
  const displayAnswer = interimTranscript
    ? `${answer}${answer ? " " : ""}${interimTranscript}`
    : answer;

  const setAnswerPhase = useCallback((value) => {
    isAnswerPhaseRef.current = value;
    setIsAnswerPhase(value);
  }, []);

  const updateAnswer = useCallback((value) => {
    answerRef.current = value;
    setAnswer(value);
  }, []);

  const updateInterim = useCallback((value) => {
    interimRef.current = value;
    setInterimTranscript(value);
  }, []);

  // Chrome ends a session on its own after a pause; keep the transcript safe
  // by turning any words that never got finalised into part of the answer.
  const commitInterim = useCallback(() => {
    const pending = interimRef.current.trim();
    if (!pending) return;

    updateAnswer(joinText(answerRef.current, pending));
    updateInterim("");
  }, [updateAnswer, updateInterim]);

  const stopMic = useCallback(() => {
    if (recognitionRef.current) {
      // A deliberate stop must not be undone by the auto-restart in onend
      suppressRestartRef.current = true;

      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }

      try {
        recognitionRef.current.stop();
      } catch {
        // Recognition may already be stopped
      }
      setIsListening(false);
    }
  }, []);

  const startMic = useCallback(() => {
    if (
      recognitionRef.current &&
      !isAIPlayingRef.current &&
      isMicOnRef.current &&
      isAnswerPhaseRef.current
    ) {
      suppressRestartRef.current = false;
      ignoreResultsRef.current = false;

      try {
        recognitionRef.current.start();
        setIsListening(true);
      } catch (error) {
        // InvalidStateError just means recognition is already running
        if (error?.name !== "InvalidStateError") {
          console.warn("Speech recognition could not start:", error);
        }
      }
    }
  }, []);

  const cancelSpeech = useCallback(() => {
    speechTokenRef.current += 1;
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
    isAIPlayingRef.current = false;
    setIsAIPlaying(false);
    setSubtitle("");
  }, []);

  const speakText = useCallback(
    (text) => {
      return new Promise((resolve) => {
        if (
          typeof window === "undefined" ||
          !window.speechSynthesis ||
          !selectedVoice ||
          isVoiceMutedRef.current
        ) {
          resolve();
          return;
        }

        const token = ++speechTokenRef.current;
        window.speechSynthesis.cancel();

        const humanText = text
          .replace(/,/g, ", ...")
          .replace(/\./g, ". .")
          .replace(/\?/g, "? .")
          .replace(/!/g, "! .")
          .replace(/;/g, "; .")
          .replace(/:/g, ": .");

        const utterance = new SpeechSynthesisUtterance(humanText);
        utterance.voice = selectedVoice;
        utterance.rate = 0.92;
        utterance.pitch = 1.05;
        utterance.volume = 1;

        const keepAlive = setInterval(() => {
          if (window.speechSynthesis.speaking) {
            window.speechSynthesis.resume();
          } else {
            clearInterval(keepAlive);
          }
        }, 10000);

        const finishSpeaking = () => {
          clearInterval(keepAlive);
          if (token !== speechTokenRef.current) {
            resolve();
            return;
          }
          if (videoRef.current) {
            videoRef.current.pause();
            videoRef.current.currentTime = 0;
          }
          isAIPlayingRef.current = false;
          setIsAIPlaying(false);
          setSubtitle("");
          resolve();
        };

        utterance.onstart = () => {
          if (token !== speechTokenRef.current) return;
          isAIPlayingRef.current = true;
          setIsAIPlaying(true);
          setIsListening(false);
          stopMic();
          if (videoRef.current) {
            videoRef.current.currentTime = 0;
            videoRef.current.play().catch(() => {});
          }
        };

        utterance.onend = finishSpeaking;
        utterance.onerror = finishSpeaking;
        setSubtitle(text);

        setTimeout(() => {
          if (token !== speechTokenRef.current) {
            clearInterval(keepAlive);
            resolve();
            return;
          }
          window.speechSynthesis.speak(utterance);
        }, 100);
      });
    },
    [selectedVoice, stopMic],
  );

  // Load available browser voices with a fallback timer so Linux/headless browsers never deadlock
  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      return undefined;
    }

    const loadVoice = () => {
      if (voiceLockedRef.current) return;
      const voices = window.speechSynthesis.getVoices();
      if (!voices.length) return;

      voiceLockedRef.current = true;

      const femaleVoice = voices.find((voice) => {
        const name = voice.name.toLowerCase();
        return (
          name.includes("female") ||
          name.includes("samantha") ||
          name.includes("siri") ||
          name.includes("zira")
        );
      });

      if (femaleVoice) {
        setSelectedVoice(femaleVoice);
        setVoiceGender("female");
        setVoicesReady(true);
        return;
      }

      const maleVoice = voices.find((voice) => {
        const name = voice.name.toLowerCase();
        return (
          (name.includes("male") && !name.includes("female")) ||
          name.includes("david") ||
          name.includes("eric") ||
          name.includes("alex")
        );
      });

      if (maleVoice) {
        setSelectedVoice(maleVoice);
        setVoiceGender("male");
        setVoicesReady(true);
        return;
      }

      setSelectedVoice(voices[0]);
      setVoiceGender("female");
      setVoicesReady(true);
    };

    loadVoice();
    window.speechSynthesis.onvoiceschanged = loadVoice;

    // Fallback: if browser never populates voices, continue silently after 600ms
    const fallbackTimer = setTimeout(() => {
      if (!voiceLockedRef.current) {
        voiceLockedRef.current = true;
        setVoicesReady(true);
      }
    }, 600);

    return () => {
      clearTimeout(fallbackTimer);
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  // Speech recognition setup
  useEffect(() => {
    const SpeechRecognition = getSpeechRecognition();

    if (!SpeechRecognition) {
      toast.info(
        getVoiceUnavailableMessage(),
        { id: VOICE_TOAST_ID, duration: 8000 }
      );
      return undefined;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;

    // Mic is unusable (denied, missing, or the speech service keeps failing):
    // turn it off, stop retrying and point the candidate at the text box.
    const disableVoiceInput = (message) => {
      suppressRestartRef.current = true;
      isMicOnRef.current = false;
      setIsMicOn(false);
      setIsListening(false);
      setMicPermissionError(message);

      toast.info(message, { id: VOICE_TOAST_ID, duration: 8000 });
    };

    const canRestart = () =>
      !suppressRestartRef.current &&
      isMicOnRef.current &&
      !isAIPlayingRef.current &&
      isAnswerPhaseRef.current &&
      !isSubmittingRef.current &&
      !evaluationRef.current;

    recognition.onstart = () => {
      setIsListening(true);
      setMicPermissionError("");
    };

    recognition.onresult = (event) => {
      if (ignoreResultsRef.current) return;

      // A healthy result means any earlier network trouble has cleared
      networkErrorsRef.current = 0;

      // event.results holds the whole session, so only walk what changed since
      // the last event. Finalised phrases join the answer exactly once; the
      // rest is the live (interim) text, which is replaced on every event.
      let finalText = "";
      let interimText = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript?.trim();

        if (!transcript) continue;

        if (result.isFinal) {
          finalText = joinText(finalText, transcript);
        } else {
          interimText = joinText(interimText, transcript);
        }
      }

      if (finalText) {
        updateAnswer(joinText(answerRef.current, finalText));
      }

      updateInterim(interimText);
    };

    recognition.onerror = (event) => {
      const error = event?.error;

      // Silence and our own stop()/abort() are normal: onend follows and
      // restarts the session if it is still wanted.
      if (error === "no-speech" || error === "aborted") {
        return;
      }

      console.warn("Speech recognition error:", error);

      if (FATAL_RECOGNITION_ERRORS.includes(error)) {
        disableVoiceInput(
          error === "audio-capture"
            ? "No microphone was found, so voice input isn't available. You can type your answer in the box."
            : "Microphone access is blocked, so voice input isn't available. You can type your answer in the box."
        );
        return;
      }

      if (error === "network") {
        networkErrorsRef.current += 1;

        if (networkErrorsRef.current >= MAX_NETWORK_ERRORS) {
          disableVoiceInput(
            "Voice input keeps losing its connection. You can type your answer in the box."
          );
          return;
        }
      }
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);

      // Words that never got finalised must not be lost or left hanging
      commitInterim();

      // Chrome ends recognition on its own after a pause; resume it so the
      // candidate can keep answering, after a short breather so start() does
      // not race the session that just closed.
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }

      if (!canRestart()) return;

      restartTimerRef.current = setTimeout(() => {
        restartTimerRef.current = null;

        // Things may have changed during the delay
        if (!canRestart()) return;

        try {
          recognition.start();
        } catch (error) {
          // InvalidStateError: a session is already running, nothing to do
          if (error?.name !== "InvalidStateError") {
            console.warn("Speech recognition could not restart:", error);
          }
        }
      }, RESTART_DELAY_MS);
    };

    recognitionRef.current = recognition;

    return () => {
      suppressRestartRef.current = true;

      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }

      // Detach first so nothing fires into an unmounted component
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;

      try {
        recognition.abort();
      } catch {
        // Recognition may already be stopped
      }
      recognitionRef.current = null;
      toast.dismiss(VOICE_TOAST_ID);
    };
    // The handlers only touch refs, state setters and module-level helpers
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Run intro and speak current question
  useEffect(() => {
    if (!voicesReady || isFinished) return undefined;

    let cancelled = false;
    isAnswerPhaseRef.current = false;

    const runPrompt = async () => {
      setAnswerPhase(false);
      stopMic();

      if (isIntroPhase) {
        const welcomeMessage = `${userName || "Candidate"}, welcome to the interview. I'm your AI interviewer.`;
        await speakText(welcomeMessage);
        if (cancelled) return;

        await speakText(
          "I'll ask you a series of questions. Please answer each question clearly in a few sentences. Let's get started.",
        );
        if (cancelled) return;

        setIsIntroPhase(false);
      } else if (currentQuestion) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        if (cancelled) return;

        if (currentIndex === questions.length - 1) {
          await speakText("Alright, this final question might be a bit more challenging.");
          if (cancelled) return;
        }

        await speakText(currentQuestion.question);
        if (cancelled) return;

        setAnswerPhase(true);
        if (isMicOnRef.current) {
          startMic();
        }
      }
    };

    runPrompt();

    return () => {
      cancelled = true;
      cancelSpeech();
    };
  }, [
    voicesReady,
    currentIndex,
    isIntroPhase,
    isFinished,
    currentQuestion,
    questions.length,
    userName,
    speakText,
    cancelSpeech,
    setAnswerPhase,
    startMic,
    stopMic,
  ]);

  const submitAnswer = useCallback(
    async (allowEmpty = false) => {
      if (submitLockRef.current || !currentQuestion) return;

      // Flush words that were still being recognised (a click mid-sentence, or
      // the timer running out) into the answer that gets sent.
      const pendingSpeech = interimRef.current.trim();
      const finalAnswer = pendingSpeech
        ? joinText(answerRef.current, pendingSpeech)
        : answerRef.current;

      if (!allowEmpty && !finalAnswer.trim()) return;

      submitLockRef.current = true;
      ignoreResultsRef.current = true;

      if (pendingSpeech) {
        updateAnswer(finalAnswer);
        updateInterim("");
      }

      setAnswerPhase(false);
      stopMic();
      setIsSubmitting(true);
      setSubmissionError("");

      try {
        const limit = currentQuestion.timeLimit || 60;
        const elapsed = Math.max(0, limit - timeLeftRef.current);
        const result = await api.post("/api/interview/submit-answer", {
          interviewId,
          questionIndex: currentIndex,
          answer: finalAnswer,
          timeTaken: elapsed,
        });

        setEvaluation(result?.data || { feedback: "Answer submitted.", score: 0 });
      } catch (error) {
        if (error.response?.status === 409) {
          setEvaluation({
            feedback: error.response?.data?.message || "Answer already recorded.",
            score: null,
          });
        } else {
          setSubmissionError(
            error.response?.data?.message ||
              "We couldn't save this answer. Your response is still here; retry when ready.",
          );
          setAnswerPhase(true);
        }
      } finally {
        setIsSubmitting(false);
        submitLockRef.current = false;
      }
    },
    [currentIndex, currentQuestion, interviewId, setAnswerPhase, stopMic, updateAnswer, updateInterim],
  );

  // Question countdown timer (never resets on unrelated rerenders)
  useEffect(() => {
    if (
      isIntroPhase ||
      !currentQuestion ||
      isSubmitting ||
      isAIPlaying ||
      evaluation ||
      isFinished ||
      !isAnswerPhase
    ) {
      return undefined;
    }

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setTimeout(() => {
            submitAnswer(true);
          }, 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [
    isIntroPhase,
    currentIndex,
    currentQuestion,
    isSubmitting,
    isAIPlaying,
    evaluation,
    isFinished,
    isAnswerPhase,
    submitAnswer,
  ]);

  const toggleMic = () => {
    if (!speechRecognitionSupported) {
      toast.info(
        getVoiceUnavailableMessage(),
        { id: VOICE_TOAST_ID, duration: 8000 }
      );
      return;
    }
    if (isMicOn) {
      stopMic();
      isMicOnRef.current = false;
      setIsMicOn(false);
    } else {
      setMicPermissionError("");
      if (!recognitionRef.current) {
        toast.info(
          getVoiceUnavailableMessage(),
          { id: VOICE_TOAST_ID, duration: 8000 }
        );
        return;
      }

      // A fresh attempt after the candidate fixed their mic or connection
      networkErrorsRef.current = 0;
      isMicOnRef.current = true;
      setIsMicOn(true);
      startMic();
    }
  };

  const toggleVoiceMute = () => {
    const nextMuted = !isVoiceMuted;
    isVoiceMutedRef.current = nextMuted;
    setIsVoiceMuted(nextMuted);
    if (nextMuted) {
      cancelSpeech();
      if (isIntroPhase) {
        setIsIntroPhase(false);
      } else if (currentQuestion && !evaluation && !isFinished) {
        setAnswerPhase(true);
        if (isMicOnRef.current) startMic();
      }
    }
  };

  const handleSkipIntroOrSpeech = () => {
    cancelSpeech();
    if (isIntroPhase) {
      setIsIntroPhase(false);
    } else if (currentQuestion && !evaluation) {
      setAnswerPhase(true);
      if (isMicOnRef.current) startMic();
    }
  };

  const finishInterview = async () => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;

    setFinishError("");
    ignoreResultsRef.current = true;
    setAnswerPhase(false);
    setIsSubmitting(true);
    stopMic();
    isMicOnRef.current = false;
    setIsMicOn(false);
    cancelSpeech();

    try {
      const result = await api.post("/api/interview/finish", { interviewId });
      setIsFinished(true);
      sessionStorage.removeItem("activeInterviewId");
      if (onFinish) {
        onFinish(result?.data);
      }
    } catch (error) {
      setFinishError(
        error.response?.data?.message ||
          "Could not finalize the interview. Please check your connection and retry.",
      );
      if (!evaluation && currentQuestion) {
        setAnswerPhase(true);
      }
    } finally {
      setIsSubmitting(false);
      submitLockRef.current = false;
    }
  };

  // Textarea edits. While live words are showing, the box displays
  // `answer + interim`, so work out which part the candidate actually changed.
  const handleAnswerChange = (e) => {
    const value = e.target.value;
    const interim = interimRef.current;

    if (interim) {
      for (const suffix of [` ${interim}`, interim]) {
        if (value.endsWith(suffix)) {
          // Edit was in the finalised text: keep the live words as they are
          updateAnswer(value.slice(0, value.length - suffix.length));
          return;
        }
      }

      // The edit touched the live words themselves: what is on screen is now
      // the candidate's own text
      updateInterim("");
    }

    updateAnswer(value);
  };

  const handleNext = async () => {
    if (advanceLockRef.current) return;
    advanceLockRef.current = true;
    setIsAdvancing(true);

    try {
      const nextIndex = currentIndex + 1;
      if (nextIndex >= questions.length) {
        await finishInterview();
        return;
      }

      updateAnswer("");
      updateInterim("");
      setEvaluation(null);
      setSubmissionError("");
      setFinishError("");
      setTimeLeft(questions[nextIndex]?.timeLimit || 60);
      setCurrentIndex(nextIndex);
    } finally {
      advanceLockRef.current = false;
      setIsAdvancing(false);
    }
  };

  const canSubmit =
    !isSubmitting &&
    !isAIPlaying &&
    isAnswerPhase &&
    Boolean((answer + " " + interimTranscript).trim());

  const answerLength = displayAnswer.length;
  const counterTone =
    answerLength >= MAX_ANSWER_LENGTH
      ? "text-red-600 dark:text-red-400 font-semibold"
      : answerLength >= MAX_ANSWER_LENGTH * 0.9
        ? "text-amber-600 dark:text-amber-400 font-semibold"
        : "text-gray-400";

  let voiceStatus;
  if (!voiceSupported) {
    voiceStatus = { label: "Voice Unavailable — Type Below", dot: "bg-gray-400", text: "text-gray-600 dark:text-gray-400", pulse: false };
  } else if (isAIPlaying) {
    voiceStatus = { label: "AI Speaking", dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400", pulse: false };
  } else if (!isMicOn) {
    voiceStatus = { label: "Mic Muted", dot: "bg-gray-400", text: "text-gray-600 dark:text-gray-400", pulse: false };
  } else if (isListening) {
    voiceStatus = { label: "Listening", dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400", pulse: true };
  } else {
    voiceStatus = { label: "Mic Ready", dot: "bg-emerald-300", text: "text-gray-600 dark:text-gray-400", pulse: false };
  }

  const handleAnswerKeyDown = (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (canSubmit) submitAnswer(false);
    }
  };

  const difficultyClass =
    DIFFICULTY_STYLES[currentQuestion?.difficulty] ||
    "bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700";
  const progressPercent = Math.round(((currentIndex + 1) / totalQuestions) * 100);

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-teal-100 dark:from-gray-950 dark:via-gray-900 dark:to-emerald-950/50 flex items-center justify-center p-4 sm:p-6">
      <Toaster position="top-center" />
      <div className="w-full max-w-[1400px] min-h-[80vh] bg-white dark:bg-gray-900 rounded-3xl shadow-2xl border border-gray-200 dark:border-gray-700 flex flex-col lg:flex-row overflow-hidden">
        {/* Left Section */}
        <div className="w-full lg:w-[35%] bg-white dark:bg-gray-900 flex flex-col items-center p-6 space-y-6 border-b lg:border-b-0 lg:border-r border-gray-200 dark:border-gray-700">
          <div className="w-full max-w-md aspect-video bg-black dark:bg-gray-700 rounded-2xl overflow-hidden shadow-xl">
            <video
              src={videoSource}
              key={videoSource}
              ref={videoRef}
              muted
              loop
              playsInline
              preload="auto"
              className="w-full h-full object-cover"
            />
          </div>

          {subtitle && (
            <div className="w-full max-w-md rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900 px-4 py-3">
              <p className="text-center text-gray-700 dark:text-gray-300 text-sm font-medium leading-relaxed">
                {subtitle}
              </p>
            </div>
          )}

          <div className="w-full max-w-md bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-md p-6 space-y-5">
            <div className="flex justify-between items-center gap-2">
              <span className="text-sm text-gray-500 dark:text-gray-400">Interview Status</span>
              <div className="flex items-center gap-2">
                {isAIPlaying ? (
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-full">
                    AI Speaking…
                  </span>
                ) : isListening ? (
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-100 dark:bg-emerald-900/40 px-2.5 py-1 rounded-full">
                    Listening…
                  </span>
                ) : isAnswerPhase ? (
                  <span className="text-xs font-medium text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 px-2.5 py-1 rounded-full">
                    Your Turn
                  </span>
                ) : (
                  <span className="text-xs font-medium text-gray-500 dark:text-gray-400">Preparing…</span>
                )}
                <button
                  type="button"
                  onClick={toggleVoiceMute}
                  aria-label={isVoiceMuted ? "Unmute AI voice" : "Mute AI voice"}
                  title={isVoiceMuted ? "Unmute AI voice" : "Mute AI voice"}
                  className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition cursor-pointer"
                >
                  {isVoiceMuted ? <FaVolumeMute size={14} /> : <FaVolumeUp size={14} />}
                </button>
              </div>
            </div>

            <div className="h-px bg-gray-200 dark:bg-gray-700" />

            <div className="flex justify-center">
              <Timer timeLeft={timeLeft} totalTime={currentQuestion?.timeLimit || 60} />
            </div>

            <div className="h-px bg-gray-200 dark:bg-gray-700" />

            <div className="grid grid-cols-2 gap-6 text-center">
              <div>
                <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 block">
                  {currentIndex + 1}
                </span>
                <span className="text-xs text-gray-400">Current Question</span>
              </div>
              <div>
                <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 block">
                  {totalQuestions}
                </span>
                <span className="text-xs text-gray-400">Total Questions</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Section */}
        <div className="flex-1 flex flex-col p-4 sm:p-6 md:p-8 relative">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                AI Smart Interview
              </h2>
              {interviewData?.role && (
                <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                  {interviewData.role} · {interviewData.mode || "Interview"}
                </p>
              )}
            </div>

            {(isIntroPhase || isAIPlaying) && (
              <button
                type="button"
                onClick={handleSkipIntroOrSpeech}
                className="text-xs font-medium px-3 py-1.5 rounded-full border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer"
              >
                {isIntroPhase ? "Skip Intro" : "Start Answering Now"}
              </button>
            )}
          </div>

          <div className="w-full h-1.5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden mb-5">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="relative mb-6 bg-gray-50 dark:bg-gray-800/60 p-4 sm:p-6 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 font-medium">
                Question {currentIndex + 1} of {totalQuestions}
              </p>
              {currentQuestion?.difficulty && (
                <span
                  className={`text-xs font-semibold capitalize px-2.5 py-0.5 rounded-full border ${difficultyClass}`}
                >
                  {currentQuestion.difficulty}
                </span>
              )}
            </div>

            <div className="text-base sm:text-lg font-semibold text-gray-800 dark:text-gray-100 leading-relaxed">
              {isIntroPhase
                ? "Welcome! Preparing your first question…"
                : currentQuestion?.question || "Waiting for question..."}
            </div>
          </div>

          <label htmlFor="candidate-answer" className="sr-only">
            Your answer
          </label>
          <textarea
            id="candidate-answer"
            value={displayAnswer}
            onChange={handleAnswerChange}
            disabled={Boolean(evaluation) || isSubmitting}
            onKeyDown={handleAnswerKeyDown}
            maxLength={MAX_ANSWER_LENGTH}
            aria-label="Your answer"
            aria-describedby="answer-hint answer-counter"
            placeholder={
              isIntroPhase
                ? "Interview starting shortly…"
                : "Type your answer here or use the microphone button below..."
            }
            className="flex-1 min-h-40 bg-gray-100 dark:bg-gray-800 p-4 sm:p-6 rounded-2xl resize-none outline-none border border-gray-200 dark:border-gray-700 focus-visible:ring-2 focus-visible:ring-emerald-500 transition text-gray-800 dark:text-gray-100 disabled:opacity-70"
          />

          <div className="mt-2 flex items-center justify-between gap-3 min-h-6 text-xs">
            <span
              role="status"
              className={`inline-flex items-center gap-2 min-w-0 font-medium ${voiceStatus.text}`}
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${voiceStatus.dot} ${voiceStatus.pulse ? "animate-pulse" : ""}`}
              />
              <span className="truncate">
                {micPermissionError || voiceStatus.label}
              </span>
            </span>
            <span className="shrink-0 tabular-nums">
              <span id="answer-hint" className="hidden sm:inline text-gray-400 mr-3">
                Ctrl+Enter to submit
              </span>
              <span id="answer-counter" className={counterTone}>
                {answerLength} / {MAX_ANSWER_LENGTH}
              </span>
            </span>
          </div>

          {!evaluation ? (
            <div className="flex flex-wrap items-center gap-3 sm:gap-4 mt-5">
              <motion.button
                type="button"
                onClick={toggleMic}
                disabled={!speechRecognitionSupported || isSubmitting}
                whileTap={{ scale: 0.9 }}
                aria-label={isMicOn ? "Mute microphone" : "Turn microphone on"}
                aria-pressed={isMicOn}
                className={`w-12 h-12 sm:w-14 sm:h-14 shrink-0 flex items-center justify-center rounded-full shadow-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${FOCUS_RING} ${
                  isListening ? "bg-emerald-600" : "bg-black dark:bg-gray-700"
                } text-white`}
              >
                {isMicOn && speechRecognitionSupported ? (
                  <FaMicrophone size={20} />
                ) : (
                  <FaMicrophoneSlash size={20} />
                )}
              </motion.button>

              <motion.button
                type="button"
                onClick={() => submitAnswer(false)}
                disabled={
                  isSubmitting ||
                  isAIPlaying ||
                  !isAnswerPhase ||
                  !(answer + " " + interimTranscript).trim()
                }
                whileTap={{ scale: 0.95 }}
                className="px-5 py-2.5 rounded-full bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 transition disabled:bg-gray-300 dark:disabled:bg-gray-700 dark:disabled:text-gray-400 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSubmitting ? "Evaluating..." : "Submit Answer"}
              </motion.button>

              <button
                type="button"
                onClick={() => submitAnswer(true)}
                disabled={isSubmitting || isAIPlaying || !isAnswerPhase}
                className="px-4 py-2.5 rounded-full border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 text-sm font-medium hover:bg-gray-100 dark:hover:bg-gray-800 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                Skip Question
              </button>

              {onFinish && (
                <motion.button
                  type="button"
                  onClick={finishInterview}
                  disabled={isSubmitting}
                  whileTap={{ scale: 0.95 }}
                  className="ml-auto px-5 py-2.5 rounded-full bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm font-medium hover:bg-gray-300 dark:hover:bg-gray-600 transition disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? "Finishing..." : "Finish Early"}
                </motion.button>
              )}

              {submissionError && (
                <div
                  className="w-full rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3 text-sm text-red-800"
                  role="alert"
                >
                  {submissionError}{" "}
                  <button
                    type="button"
                    onClick={() => submitAnswer(!displayAnswer.trim())}
                    disabled={isSubmitting}
                    className="ml-2 font-semibold underline cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {finishError && (
                <div
                  className="w-full rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3 text-sm text-red-800"
                  role="alert"
                >
                  {finishError}{" "}
                  <button
                    type="button"
                    onClick={finishInterview}
                    disabled={isSubmitting}
                    className="ml-2 font-semibold underline cursor-pointer"
                  >
                    Retry Finish
                  </button>
                </div>
              )}
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="mt-5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-5 rounded-2xl shadow-sm space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-emerald-800 dark:text-emerald-300 font-semibold">AI Evaluation</p>
                {evaluation.score != null && (
                  <span className="rounded-full bg-emerald-600 px-3 py-0.5 text-xs font-semibold text-white">
                    Score: {evaluation.score}/10
                  </span>
                )}
              </div>
              <p className="text-emerald-800 dark:text-emerald-300 text-sm leading-relaxed">
                {evaluation.feedback}
              </p>
              {evaluation.strengths?.length > 0 && (
                <p className="text-xs text-emerald-900 dark:text-emerald-200">
                  <strong>Strengths:</strong> {evaluation.strengths.join(" · ")}
                </p>
              )}
              {evaluation.suggestions?.length > 0 && (
                <p className="text-xs text-emerald-900 dark:text-emerald-200">
                  <strong>Tip:</strong> {evaluation.suggestions[0]}
                </p>
              )}

              {finishError && (
                <div
                  className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3 text-sm text-red-800"
                  role="alert"
                >
                  {finishError}
                </div>
              )}

              <button
                type="button"
                onClick={handleNext}
                disabled={isAdvancing || isSubmitting}
                aria-busy={isAdvancing || isSubmitting}
                className={`w-full min-h-11 bg-gradient-to-r from-emerald-600 to-teal-500 text-white py-3 rounded-xl shadow-md hover:opacity-90 transition flex items-center justify-center gap-2 font-medium disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer ${FOCUS_RING}`}
              >
                {isSubmitting
                  ? "Generating Report..."
                  : isAdvancing
                    ? "Loading..."
                    : currentIndex + 1 >= questions.length
                      ? "Finish & View Report"
                      : "Next Question"}
                {!isSubmitting && !isAdvancing && <BsArrowRight size={18} aria-hidden="true" />}
              </button>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}

export default Step2Interview;
