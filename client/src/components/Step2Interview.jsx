import { useCallback, useEffect, useRef, useState } from "react";
import femaleVideo from "../assets/Videos/female-ai.mp4?url";
import maleVideo from "../assets/Videos/male-ai.mp4?url";
import Timer from "./Timer.jsx";
import { motion } from "motion/react";
import { FaMicrophone, FaMicrophoneSlash, FaVolumeMute, FaVolumeUp } from "react-icons/fa";
import api from "../api";
import { BsArrowRight } from "react-icons/bs";

const DIFFICULTY_STYLES = {
  easy: "bg-emerald-50 text-emerald-700 border-emerald-200",
  medium: "bg-amber-50 text-amber-700 border-amber-200",
  hard: "bg-rose-50 text-rose-700 border-rose-200",
};

const getSpeechRecognitionCtor = () =>
  typeof window !== "undefined"
    ? window.SpeechRecognition || window.webkitSpeechRecognition || null
    : null;

function Step2Interview({ interviewData = null, onFinish = null, initialIndex = 0 }) {
  const questions = interviewData?.questions || [];
  const interviewId = interviewData?.interviewId || interviewData?._id;
  const userName = interviewData?.userName;
  const totalQuestions = questions.length || 5;
  const safeInitialIndex = Math.min(Math.max(0, initialIndex), Math.max(0, questions.length - 1));

  const [isListening, setIsListening] = useState(false);
  const [answer, setAnswer] = useState("");
  const [evaluation, setEvaluation] = useState(null);
  const [isIntroPhase, setIsIntroPhase] = useState(safeInitialIndex === 0);
  const [isMicOn, setIsMicOn] = useState(true);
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

  const recognitionRef = useRef(null);
  const videoRef = useRef(null);
  const isAIPlayingRef = useRef(false);
  const isMicOnRef = useRef(true);
  const isVoiceMutedRef = useRef(false);
  const speechTokenRef = useRef(0);
  const suppressRestartRef = useRef(false);
  const isAnswerPhaseRef = useRef(false);
  const voiceLockedRef = useRef(false);
  const submitLockRef = useRef(false);
  const answerRef = useRef("");
  const timeLeftRef = useRef(timeLeft);

  useEffect(() => {
    answerRef.current = answer;
    timeLeftRef.current = timeLeft;
  }, [answer, timeLeft]);

  const currentQuestion = questions[currentIndex] || null;
  const speechRecognitionSupported = Boolean(getSpeechRecognitionCtor());
  const videoSource = voiceGender === "male" ? maleVideo : femaleVideo;

  const setAnswerPhase = useCallback((value) => {
    isAnswerPhaseRef.current = value;
    setIsAnswerPhase(value);
  }, []);

  const stopMic = useCallback(() => {
    if (recognitionRef.current) {
      suppressRestartRef.current = true;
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
      try {
        recognitionRef.current.start();
        setIsListening(true);
      } catch {
        // Browser throws if recognition is already running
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
    const SpeechRecognition = getSpeechRecognitionCtor();
    if (!SpeechRecognition) {
      return undefined;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onstart = () => {
      setIsListening(true);
      setMicPermissionError("");
    };

    recognition.onresult = (event) => {
      const lastResult = event.results[event.results.length - 1];
      const transcript = lastResult?.[0]?.transcript?.trim();
      if (!transcript) return;
      setAnswer((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };

    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        isMicOnRef.current = false;
        setIsMicOn(false);
        setMicPermissionError(
          "Microphone permission denied. Please allow mic access or type your answer below.",
        );
      }
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
      if (
        !suppressRestartRef.current &&
        isMicOnRef.current &&
        !isAIPlayingRef.current &&
        isAnswerPhaseRef.current
      ) {
        try {
          recognition.start();
        } catch {
          // Already restarted
        }
      }
    };

    recognitionRef.current = recognition;

    return () => {
      suppressRestartRef.current = true;
      try {
        recognition.stop();
      } catch {
        // Already stopped
      }
      recognitionRef.current = null;
    };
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
      const currentAnswer = answerRef.current;
      if (!allowEmpty && !currentAnswer.trim()) return;

      submitLockRef.current = true;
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
          answer: currentAnswer,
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
    [currentIndex, currentQuestion, interviewId, setAnswerPhase, stopMic],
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
    if (!speechRecognitionSupported) return;
    if (isMicOn) {
      stopMic();
      isMicOnRef.current = false;
      setIsMicOn(false);
    } else {
      setMicPermissionError("");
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

  const handleNext = async () => {
    const nextIndex = currentIndex + 1;
    if (nextIndex >= questions.length) {
      await finishInterview();
      return;
    }

    setAnswer("");
    setEvaluation(null);
    setSubmissionError("");
    setFinishError("");
    setTimeLeft(questions[nextIndex]?.timeLimit || 60);
    setCurrentIndex(nextIndex);
  };

  const difficultyClass =
    DIFFICULTY_STYLES[currentQuestion?.difficulty] ||
    "bg-gray-100 text-gray-700 border-gray-200";
  const progressPercent = Math.round(((currentIndex + 1) / totalQuestions) * 100);

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-teal-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[1400px] min-h-[80vh] bg-white rounded-3xl shadow-2xl border border-gray-200 flex flex-col lg:flex-row overflow-hidden">
        {/* Left Section */}
        <div className="w-full lg:w-[35%] bg-white flex flex-col items-center p-6 space-y-6 border-b lg:border-b-0 lg:border-r border-gray-200">
          <div className="w-full max-w-md rounded-2xl overflow-hidden shadow-xl bg-black">
            <video
              src={videoSource}
              key={videoSource}
              ref={videoRef}
              muted
              loop
              playsInline
              preload="auto"
              className="w-full h-auto object-cover"
            />
          </div>

          {subtitle && (
            <div className="w-full max-w-md rounded-xl bg-emerald-50/70 border border-emerald-100 px-4 py-3">
              <p className="text-center text-gray-700 text-sm font-medium leading-relaxed">
                {subtitle}
              </p>
            </div>
          )}

          <div className="w-full max-w-md bg-white border border-gray-200 rounded-2xl shadow-md p-6 space-y-5">
            <div className="flex justify-between items-center gap-2">
              <span className="text-sm text-gray-500">Interview Status</span>
              <div className="flex items-center gap-2">
                {isAIPlaying ? (
                  <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-full">
                    AI Speaking…
                  </span>
                ) : isListening ? (
                  <span className="text-xs font-semibold text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-full">
                    Listening…
                  </span>
                ) : isAnswerPhase ? (
                  <span className="text-xs font-medium text-gray-600 bg-gray-100 px-2.5 py-1 rounded-full">
                    Your Turn
                  </span>
                ) : (
                  <span className="text-xs font-medium text-gray-500">Preparing…</span>
                )}
                <button
                  type="button"
                  onClick={toggleVoiceMute}
                  aria-label={isVoiceMuted ? "Unmute AI voice" : "Mute AI voice"}
                  title={isVoiceMuted ? "Unmute AI voice" : "Mute AI voice"}
                  className="p-2 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 transition cursor-pointer"
                >
                  {isVoiceMuted ? <FaVolumeMute size={14} /> : <FaVolumeUp size={14} />}
                </button>
              </div>
            </div>

            <div className="h-px bg-gray-200" />

            <div className="flex justify-center">
              <Timer timeLeft={timeLeft} totalTime={currentQuestion?.timeLimit || 60} />
            </div>

            <div className="h-px bg-gray-200" />

            <div className="grid grid-cols-2 gap-6 text-center">
              <div>
                <span className="text-2xl font-bold text-emerald-600 block">
                  {currentIndex + 1}
                </span>
                <span className="text-xs text-gray-400">Current Question</span>
              </div>
              <div>
                <span className="text-2xl font-bold text-emerald-600 block">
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
              <h2 className="text-xl sm:text-2xl font-bold text-emerald-600">
                AI Smart Interview
              </h2>
              {interviewData?.role && (
                <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                  {interviewData.role} · {interviewData.mode || "Interview"}
                </p>
              )}
            </div>

            {(isIntroPhase || isAIPlaying) && (
              <button
                type="button"
                onClick={handleSkipIntroOrSpeech}
                className="text-xs font-medium px-3 py-1.5 rounded-full border border-emerald-200 text-emerald-700 hover:bg-emerald-50 transition cursor-pointer"
              >
                {isIntroPhase ? "Skip Intro" : "Start Answering Now"}
              </button>
            )}
          </div>

          <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden mb-5">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="relative mb-6 bg-gray-50 p-4 sm:p-6 rounded-2xl border border-gray-200 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <p className="text-xs sm:text-sm text-gray-500 font-medium">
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

            <div className="text-base sm:text-lg font-semibold text-gray-800 leading-relaxed">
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
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            disabled={Boolean(evaluation) || isSubmitting}
            maxLength={5000}
            placeholder={
              isIntroPhase
                ? "Interview starting shortly…"
                : "Type your answer here or use the microphone button below..."
            }
            className="flex-1 min-h-[160px] bg-gray-100 p-4 sm:p-6 rounded-2xl resize-none outline-none border border-gray-200 focus:ring-2 focus:ring-emerald-500 transition text-gray-800 disabled:opacity-70"
          />

          <div className="mt-2 flex items-center justify-between text-xs text-gray-400">
            <span>
              {!speechRecognitionSupported
                ? "Voice input unavailable in this browser — text input enabled."
                : micPermissionError
                  ? micPermissionError
                  : isListening
                    ? "Microphone active — transcribing speech..."
                    : isMicOn
                      ? "Microphone ready"
                      : "Microphone muted"}
            </span>
            <span>{answer.length} / 5000</span>
          </div>

          {!evaluation ? (
            <div className="flex flex-wrap items-center gap-3 sm:gap-4 mt-5">
              <motion.button
                type="button"
                onClick={toggleMic}
                disabled={!speechRecognitionSupported || isSubmitting}
                whileTap={{ scale: 0.9 }}
                aria-label={isMicOn ? "Mute microphone" : "Unmute microphone"}
                className={`w-12 h-12 sm:w-14 sm:h-14 flex items-center justify-center rounded-full shadow-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isListening ? "bg-emerald-600" : "bg-black"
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
                disabled={isSubmitting || isAIPlaying || !isAnswerPhase || !answer.trim()}
                whileTap={{ scale: 0.95 }}
                className="px-5 py-2.5 rounded-full bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 transition disabled:bg-gray-300 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSubmitting ? "Evaluating..." : "Submit Answer"}
              </motion.button>

              <button
                type="button"
                onClick={() => submitAnswer(true)}
                disabled={isSubmitting || isAIPlaying || !isAnswerPhase}
                className="px-4 py-2.5 rounded-full border border-gray-300 text-gray-700 text-sm font-medium hover:bg-gray-100 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                Skip Question
              </button>

              {onFinish && (
                <motion.button
                  type="button"
                  onClick={finishInterview}
                  disabled={isSubmitting}
                  whileTap={{ scale: 0.95 }}
                  className="ml-auto px-5 py-2.5 rounded-full bg-gray-200 text-gray-700 text-sm font-medium hover:bg-gray-300 transition disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? "Finishing..." : "Finish Early"}
                </motion.button>
              )}

              {submissionError && (
                <div
                  className="w-full rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
                  role="alert"
                >
                  {submissionError}{" "}
                  <button
                    type="button"
                    onClick={() => submitAnswer(!answer.trim())}
                    disabled={isSubmitting}
                    className="ml-2 font-semibold underline cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {finishError && (
                <div
                  className="w-full rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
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
              className="mt-5 bg-emerald-50 border border-emerald-200 p-5 rounded-2xl shadow-sm space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-emerald-800 font-semibold">AI Evaluation</p>
                {evaluation.score != null && (
                  <span className="rounded-full bg-emerald-600 px-3 py-0.5 text-xs font-semibold text-white">
                    Score: {evaluation.score}/10
                  </span>
                )}
              </div>
              <p className="text-emerald-800 text-sm leading-relaxed">
                {evaluation.feedback}
              </p>
              {evaluation.strengths?.length > 0 && (
                <p className="text-xs text-emerald-900">
                  <strong>Strengths:</strong> {evaluation.strengths.join(" · ")}
                </p>
              )}
              {evaluation.suggestions?.length > 0 && (
                <p className="text-xs text-emerald-900">
                  <strong>Tip:</strong> {evaluation.suggestions[0]}
                </p>
              )}

              {finishError && (
                <div
                  className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
                  role="alert"
                >
                  {finishError}
                </div>
              )}

              <button
                type="button"
                onClick={handleNext}
                disabled={isSubmitting}
                className="w-full bg-gradient-to-r from-emerald-600 to-teal-500 text-white py-3 rounded-xl shadow-md hover:opacity-90 transition flex items-center justify-center gap-2 font-medium disabled:opacity-60 cursor-pointer"
              >
                {isSubmitting
                  ? "Generating Report..."
                  : currentIndex + 1 >= questions.length
                    ? "Finish & View Report"
                    : "Next Question"}
                {!isSubmitting && <BsArrowRight size={18} />}
              </button>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}

export default Step2Interview;
