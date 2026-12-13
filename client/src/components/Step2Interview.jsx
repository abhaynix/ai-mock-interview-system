import { useEffect, useRef, useState } from "react";
import femaleVideo from "../assets/Videos/female-ai.mp4?url";
import maleVideo from "../assets/Videos/male-ai.mp4?url";
import Timer from "./Timer.jsx";
import { motion } from "motion/react";
import { FaMicrophone, FaMicrophoneSlash, FaRedo } from "react-icons/fa";
import axios from "axios";
import { BsArrowRight } from "react-icons/bs";
import { ImSpinner2 } from "react-icons/im";
import { Toaster, toast } from "sonner";
import { serverUrl as ServerUrl } from "../config";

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
const SUBMIT_TOAST_ID = "submit-answer";
const SUBMIT_TIMEOUT_MS = 30000;
// How long to wait for the browser to list voices before carrying on without one
const VOICE_LOAD_TIMEOUT_MS = 2000;

// Mirrors the server's limit on /api/interview/submit-answer
const MAX_ANSWER_LENGTH = 5000;
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2";

const getSubmitErrorMessage = (error) => {
  const status = error?.response?.status;
  if (status === 429) return "Too many requests. Wait a moment, then submit again.";
  if (status === 503) return "The server is busy. Your answer is still here, so try again.";
  if (error?.code === "ECONNABORTED") return "The request timed out. Submit again to retry.";
  if (!error?.response) return "Network problem. Check your connection, then submit again.";
  return error.response.data?.message || "Could not submit your answer. Please try again.";
};

// Join two pieces of text with exactly one space between them
const joinText = (base, addition) => {
  const text = (addition || "").trim();
  if (!text) return base;
  if (!base) return text;
  return /\s$/.test(base) ? `${base}${text}` : `${base} ${text}`;
};

function Step2Interview({ interviewData = null, onFinish = null }) {
  const [isListening, setIsListening] = useState(false);
  const [answer, setAnswer] = useState("");
  // Words still being recognised. Kept apart from `answer` so the candidate's
  // manual edits in the textarea are never overwritten by a late result.
  const [interimTranscript, setInterimTranscript] = useState("");
  const [feedback, setFeedback] = useState("");
  const [isIntroPhase, setIsIntroPhase] = useState(true);
  const [isMicOn, setIsMicOn] = useState(() => Boolean(getSpeechRecognition()));
  const [isAIPlaying, setIsAIPlaying] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedVoice, setSelectedVoice] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [voiceGender, setVoiceGender] = useState("female");
  const [subtitle, setSubtitle] = useState("");
  // The candidate's turn: opens only once the AI has finished the question
  const [isAnswerPhase, setIsAnswerPhase] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const advanceLockRef = useRef(false);
  // Set when a submit fails: freezes the clock and keeps the answer for a retry
  const [submitFailed, setSubmitFailed] = useState(false);
  const [finishFailed, setFinishFailed] = useState(false);
  const [voicesTimedOut, setVoicesTimedOut] = useState(false);
  const textareaRef = useRef(null);
  // Per-question answer and feedback, handed to the report on finish
  const reviewRef = useRef([]);
  const [voiceSupported] = useState(() => Boolean(getSpeechRecognition()));

  const recognitionRef = useRef(null);
  const videoRef = useRef(null);

  // Browser callbacks (speech synthesis, recognition) outlive the render that
  // created them, so they must read live values through refs, not closures.
  const isAIPlayingRef = useRef(false);
  const isMicOnRef = useRef(Boolean(getSpeechRecognition()));
  const speechTokenRef = useRef(0);
  const suppressRestartRef = useRef(false);
  // Latest answer / interim text for the recognition callbacks and for submit,
  // which can run before the matching state re-render has landed.
  const answerRef = useRef("");
  const interimRef = useRef("");
  const isSubmittingRef = useRef(false);
  const feedbackRef = useRef("");
  const restartTimerRef = useRef(null);
  const networkErrorsRef = useRef(0);
  // Set once an answer is submitted so a late final result from the closing
  // recognition session cannot append to (and duplicate) the sent answer.
  const ignoreResultsRef = useRef(false);
  // The mic and the speech callbacks need the candidate's turn synchronously,
  // before the isAnswerPhase re-render lands.
  const isAnswerPhaseRef = useRef(false);
  // The voice is picked once; onvoiceschanged must not re-pick it mid-interview
  const voiceLockedRef = useRef(false);
  // Guards the one-submission-per-question rule across the Submit button and
  // the timer expiring in the same tick.
  const submitLockRef = useRef(false);

  const questions = interviewData?.questions || [];
  const interviewId = interviewData?.interviewId;
  const userName = interviewData?.userName;

  const currentQuestion = questions[currentIndex];

  const setAnswerPhase = (value) => {
    isAnswerPhaseRef.current = value;
    setIsAnswerPhase(value);
  };

  // State and ref are always updated together
  const updateAnswer = (value) => {
    answerRef.current = value;
    setAnswer(value);
  };

  const updateInterim = (value) => {
    interimRef.current = value;
    setInterimTranscript(value);
  };

  // Chrome ends a session on its own after a pause; keep the transcript safe
  // by turning any words that never got finalised into part of the answer.
  const commitInterim = () => {
    const pending = interimRef.current.trim();
    if (!pending) return;

    updateAnswer(joinText(answerRef.current, pending));
    updateInterim("");
  };

  const stopMic = () => {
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
  };

  const startMic = () => {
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
  };

  const totalQuestions = questions.length || 5;

  const [timeLeft, setTimeLeft] = useState(
    currentQuestion?.timeLimit || 60
  );

  const videoSource =
    voiceGender === "male" ? maleVideo : femaleVideo;

  // What the candidate sees: finalised text plus the words still being spoken
  const displayAnswer = interimTranscript
    ? `${answer}${answer ? " " : ""}${interimTranscript}`
    : answer;

  // Load available browser voices
  useEffect(() => {
    if (!window.speechSynthesis) return;

    const loadVoice = () => {
      // Chrome fires onvoiceschanged more than once; re-selecting a voice would
      // change the effect dependency and make the current question repeat.
      if (voiceLockedRef.current) return;

      const voices = window.speechSynthesis.getVoices();

      if (!voices.length) return;

      voiceLockedRef.current = true;

      // Try to find a female voice
      const femaleVoice = voices.find(
        (voice) =>
          voice.name.toLowerCase().includes("female") ||
          voice.name.toLowerCase().includes("samantha") ||
          voice.name.toLowerCase().includes("siri") ||
          voice.name.toLowerCase().includes("zira")
      );

      if (femaleVoice) {
        setSelectedVoice(femaleVoice);
        setVoiceGender("female");
        return;
      }

      // Try to find a male voice
      const maleVoice = voices.find(
        (voice) =>
          // "female" contains "male", so exclude it before matching
          (voice.name.toLowerCase().includes("male") &&
            !voice.name.toLowerCase().includes("female")) ||
          voice.name.toLowerCase().includes("david") ||
          voice.name.toLowerCase().includes("eric") ||
          voice.name.toLowerCase().includes("alex")
      );

      if (maleVoice) {
        setSelectedVoice(maleVoice);
        setVoiceGender("male");
        return;
      }

      // If no specific voice is found, use the default voice
      setSelectedVoice(voices[0]);
      setVoiceGender("female");
    };

    loadVoice();

    window.speechSynthesis.onvoiceschanged = loadVoice;

    // Some browsers never list a voice; don't leave the interview on the intro
    const fallback = setTimeout(() => {
      if (!voiceLockedRef.current) {
        voiceLockedRef.current = true;
        setVoicesTimedOut(true);
      }
    }, VOICE_LOAD_TIMEOUT_MS);

    return () => {
      clearTimeout(fallback);
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  // Speak text using browser speech synthesis
  const speakText = (text) => {
    return new Promise((resolve) => {
      if (!window.speechSynthesis || !selectedVoice) {
        resolve();
        return;
      }

      // Any utterance issued earlier is now stale and must not touch state
      const token = ++speechTokenRef.current;

      window.speechSynthesis.cancel();

      // Add natural pauses for punctuation
      const humanText = text
        .replace(/,/g, ", ...")
        .replace(/\./g, ". .")
        .replace(/\?/g, "? .")
        .replace(/!/g, "! .")
        .replace(/;/g, "; .")
        .replace(/:/g, ": .")
        .replace(/"/g, '" .')
        .replace(/'/g, "' .")
        .replace(/\(/g, "( .");

      const utterance = new SpeechSynthesisUtterance(humanText);

      utterance.voice = selectedVoice;

      // Humanize speech
      utterance.rate = 0.92;
      utterance.pitch = 1.05;
      utterance.volume = 1;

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

      const finishSpeaking = () => {
        // A newer utterance already took over the avatar and the mic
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

      utterance.onend = finishSpeaking;

      utterance.onerror = finishSpeaking;

      // Chrome stops speaking after ~15s unless resumed periodically
      const keepAlive = setInterval(() => {
        if (window.speechSynthesis.speaking) {
          window.speechSynthesis.resume();
        } else {
          clearInterval(keepAlive);
        }
      }, 10000);

      const clearKeepAlive = () => clearInterval(keepAlive);
      utterance.addEventListener("end", clearKeepAlive);
      utterance.addEventListener("error", clearKeepAlive);

      setSubtitle(text);

      // Chrome ignores speak() fired in the same tick as cancel()
      setTimeout(() => {
        if (token !== speechTokenRef.current) {
          clearInterval(keepAlive);
          resolve();
          return;
        }

        window.speechSynthesis.speak(utterance);
      }, 100);
    });
  };

  // Stop whatever the AI is saying and reset the avatar
  const cancelSpeech = () => {
    speechTokenRef.current++;

    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }

    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }

    isAIPlayingRef.current = false;
    setIsAIPlaying(false);
    setSubtitle("");
  };

  // Run introduction and questions
  useEffect(() => {
    // Without speech synthesis there is no voice to wait for; run the flow
    // silently instead of leaving the interview stuck on the intro phase.
    if (window.speechSynthesis && !selectedVoice && !voicesTimedOut) {
      return;
    }

    if (isFinished) return;

    let cancelled = false;

    // A new question always starts in the AI's turn, never the candidate's
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: resets the turn when the question changes
    setAnswerPhase(false);
    stopMic();

    const runIntro = async () => {
      if (isIntroPhase) {
        const welcomeMessage = `${userName || "Candidate"}, welcome to the interview. I'm your AI interviewer.`;

        await speakText(welcomeMessage);
        if (cancelled) return;

        await speakText(
          "I'll ask you a series of questions. Please answer each question in a few sentences. Let's get started."
        );
        if (cancelled) return;

        setIsIntroPhase(false);
      } else if (currentQuestion) {
        await new Promise((resolve) =>
          setTimeout(resolve, 800)
        );
        if (cancelled) return;

        // If last question, make it harder
        if (currentIndex === questions.length - 1) {
          await speakText(
            "Alright, this one might be a bit more challenging."
          );
          if (cancelled) return;
        }

        await speakText(currentQuestion.question);
        if (cancelled) return;

        // The question has been fully spoken: hand the turn to the candidate,
        // which is what starts the timer.
        setAnswerPhase(true);

        if (isMicOnRef.current) {
          startMic();
        }
      }
    };

    runIntro();

    // Leaving this question (or a Strict Mode remount) must silence the
    // speech that belongs to it before the next one begins.
    return () => {
      cancelled = true;
      cancelSpeech();
    };
  }, [
    selectedVoice,
    voicesTimedOut,
    currentIndex,
    isIntroPhase,
    isFinished,
  ]);

  // Warn before a refresh or tab close throws the session away. Finishing hands
  // over to the report, which unmounts this component and removes the listener.
  useEffect(() => {
    const warnBeforeLeaving = (event) => {
      event.preventDefault();
      event.returnValue = ""; // still required by some browsers
    };

    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, []);

  // Put the cursor in the answer box once the AI has finished asking
  useEffect(() => {
    if (isAnswerPhase && !isAIPlaying) {
      textareaRef.current?.focus();
    }
  }, [isAnswerPhase, isAIPlaying, currentIndex]);

  // Reset timer whenever question changes
  useEffect(() => {
    if (currentQuestion) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: restart the clock for each question
      setTimeLeft(currentQuestion.timeLimit || 60);
    }
  }, [currentIndex, currentQuestion]);

  // Recognition callbacks outlive the render that created them, so they read
  // these through refs.
  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
    feedbackRef.current = feedback;
  }, [isSubmitting, feedback]);

  // Question timer
  useEffect(() => {
    if (isIntroPhase) return;
    if (!currentQuestion) return;
    if(isSubmitting) return;
    // A replay (during the candidate's turn) must not pause the clock
    if (isAIPlaying && !isAnswerPhase) return;
    if (submitFailed) return;
    if (feedback) return;
    if (isFinished) return;
    // Nothing ticks until the AI has finished asking
    if (!isAnswerPhase) return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }

        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isIntroPhase, currentIndex, currentQuestion, isSubmitting, isAIPlaying, feedback, isFinished, isAnswerPhase, submitFailed]);

  // Speech recognition setup
  useEffect(() => {
    const SpeechRecognition = getSpeechRecognition();

    if (!SpeechRecognition) {
      toast.info(
        getVoiceUnavailableMessage(),
        { id: VOICE_TOAST_ID, duration: 8000 }
      );
      return;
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

      toast.info(message, { id: VOICE_TOAST_ID, duration: 8000 });
    };

    const canRestart = () =>
      !suppressRestartRef.current &&
      isMicOnRef.current &&
      !isAIPlayingRef.current &&
      isAnswerPhaseRef.current &&
      !isSubmittingRef.current &&
      !feedbackRef.current;

    recognition.onstart = () => {
      setIsListening(true);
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
      // stop() fires onend; without this the handler would restart a
      // recognition session that outlives the component.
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

  const toggleMic = () => {
    if (isMicOn) {
      stopMic();
      isMicOnRef.current = false;
      setIsMicOn(false);
      setIsListening(false);
    } else {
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

  const submitAnswer = async () => {
    // Ref, not state: the Submit click and the timer hitting zero can land in
    // the same tick, before isSubmitting has re-rendered.
    if (submitLockRef.current) return;
    if (!currentQuestion) return;

    submitLockRef.current = true;
    toast.dismiss(SUBMIT_TOAST_ID);
    if (isAIPlayingRef.current) cancelSpeech(); // a replay may still be talking
    setSubmitFailed(false);

    // Flush words that were still being recognised (a click mid-sentence, or
    // the timer running out) into the answer that gets sent. Refs, not state:
    // they hold the latest text even if a result landed after the last render.
    const pendingSpeech = interimRef.current.trim();
    const finalAnswer = pendingSpeech
      ? joinText(answerRef.current, pendingSpeech)
      : answerRef.current;

    // Whatever the closing recognition session still delivers belongs to an
    // answer that has already been sent
    ignoreResultsRef.current = true;

    if (pendingSpeech) {
      updateAnswer(finalAnswer);
      updateInterim("");
    }

    setAnswerPhase(false);
    stopMic();
    setIsSubmitting(true);

    try {
      const result = await axios.post(
        ServerUrl + "/api/interview/submit-answer",
        {
          interviewId,
          questionIndex: currentIndex,
          answer: finalAnswer.slice(0, MAX_ANSWER_LENGTH),
          timeTaken:
            (currentQuestion.timeLimit || 60) - timeLeft,
        },{withCredentials: true, timeout: SUBMIT_TIMEOUT_MS}
      );

      reviewRef.current[currentIndex] = {
        answer: finalAnswer,
        feedback: result?.data?.feedback || "",
      };

      // Showing feedback hands control to the "Next Question" button, which
      // is what advances currentIndex.
      setFeedback(
        result?.data?.feedback || "Answer submitted."
      );
    } catch (error) {
      console.error(
        "Error submitting answer:",
        error
      );

      // Keep the typed answer and reopen the turn so it can be sent again.
      // The clock stays frozen, so a retry reports the same time taken.
      setSubmitFailed(true);
      setAnswerPhase(true);
      toast.error(getSubmitErrorMessage(error), {
        id: SUBMIT_TOAST_ID,
        duration: 8000,
      });
      startMic();
    } finally {
      setIsSubmitting(false);
      submitLockRef.current = false;
    }
  };
  // Time is up: submit whatever the candidate has, using the normal path
  useEffect(() => {
    if (!isAnswerPhase) return;
    if (isFinished) return;
    if (feedback) return;
    // Never auto-resubmit after a failure: that would loop while offline
    if (submitFailed) return;
    if (timeLeft > 0) return;

    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: the expired clock submits
    submitAnswer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft, isAnswerPhase, isFinished, feedback, submitFailed]);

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

  const handleNext = async ()=> {
    // Ref, not state: a fast double-click lands before the re-render
    if (advanceLockRef.current) return;
    advanceLockRef.current = true;
    setIsAdvancing(true);

    try {
      // Also covers "Skip question" after a failed submit
      setAnswerPhase(false);
      stopMic();
      setSubmitFailed(false);
      toast.dismiss(SUBMIT_TOAST_ID);
      updateAnswer("")
      updateInterim("")
      setFeedback("")

      if (currentIndex + 1 >= questions.length) {
        finishInterview();
        return;
      }
      await speakText("Alright, let's move to the next question.");

      setCurrentIndex(currentIndex + 1);
    } finally {
      advanceLockRef.current = false;
      setIsAdvancing(false);
    }
  }

  const canSubmit =
    !isSubmitting &&
    !isAIPlaying &&
    isAnswerPhase &&
    // A timed-out empty answer that failed to send must still be retryable
    (submitFailed || Boolean((answer + " " + interimTranscript).trim()));

  const canReplay =
    Boolean(window.speechSynthesis && selectedVoice && currentQuestion) &&
    (isAnswerPhase || Boolean(feedback)) &&
    !isSubmitting &&
    !isAIPlaying &&
    !isAdvancing &&
    !isFinished;

  const replayQuestion = async () => {
    if (!canReplay) return;
    stopMic(); // don't transcribe the AI's own voice
    await speakText(currentQuestion.question);
    // No-op unless it is still the candidate's turn with the mic on
    startMic();
  };

  const answerLength = displayAnswer.length;
  const counterTone =
    answerLength >= MAX_ANSWER_LENGTH
      ? "text-red-600 font-semibold"
      : answerLength >= MAX_ANSWER_LENGTH * 0.9
        ? "text-amber-600 font-semibold"
        : "text-gray-400";

  let voiceStatus;
  if (!voiceSupported) {
    voiceStatus = { label: "Voice Unavailable — Type Below", dot: "bg-gray-400", text: "text-gray-600", pulse: false };
  } else if (isAIPlaying) {
    voiceStatus = { label: "AI Speaking", dot: "bg-emerald-500", text: "text-emerald-700", pulse: false };
  } else if (!isMicOn) {
    voiceStatus = { label: "Mic Muted", dot: "bg-gray-400", text: "text-gray-600", pulse: false };
  } else if (isListening) {
    voiceStatus = { label: "Listening", dot: "bg-emerald-500", text: "text-emerald-700", pulse: true };
  } else {
    voiceStatus = { label: "Mic Ready", dot: "bg-emerald-300", text: "text-gray-600", pulse: false };
  }

  // Ctrl+Enter / Cmd+Enter submits, under the same rules as the button
  const handleAnswerKeyDown = (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (canSubmit) submitAnswer();
    }
  };

  const finishInterview = async () =>{
    if (submitLockRef.current) return;

    submitLockRef.current = true

    toast.dismiss(SUBMIT_TOAST_ID)
    setFinishFailed(false)
    setIsFinished(true)
    setAnswerPhase(false)
    setIsSubmitting(true)

    stopMic()
    isMicOnRef.current = false
    setIsMicOn(false)
    cancelSpeech()

    try {
      const result = await axios.post(ServerUrl + "/api/interview/finish", {
        interviewId }, {withCredentials: true})

      if (onFinish) {
        onFinish({ ...result?.data, review: reviewRef.current })
      }
    } catch (error) {
      console.error("Error finishing interview:", error)
      setFinishFailed(true)
      toast.error("Could not finish the interview. Check your connection and retry.", {
        id: SUBMIT_TOAST_ID,
      })
    } finally {
      setIsSubmitting(false)
      submitLockRef.current = false
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-teal-100 flex items-center justify-center p-4 sm:p-6">
      <Toaster position="top-center" />
      <div className="w-full max-w-[1400px] min-h-[80vh] bg-white rounded-3xl shadow-2xl border border-gray-200 flex flex-col lg:flex-row overflow-hidden">

        {/* Left Section */}
        <div className="w-full lg:w-[35%] bg-white flex flex-col items-center p-6 space-y-6 border-r border-gray-200">

          <div className="w-full max-w-md aspect-video bg-gray-100 rounded-2xl overflow-hidden shadow-xl">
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
            <div className="text-sm text-gray-500 mt-2">
              <p className="text-center text-gray-700 text-sm sm:text-base font-medium leading-relaxed">
                {subtitle}
              </p>
            </div>
          )}

          <div className="w-full max-w-md bg-white border border-gray-200 rounded-2xl shadow-md p-6 space-y-5">

            <div className="flex justify-between items-center">
              <span className="text-sm text-gray-500">
                Interview Status
              </span>

              {isAIPlaying && (
                <span className="text-sm font-semibold text-emerald-600">
                  AI Speaking...
                </span>
              )}
            </div>

            <div className="h-px bg-gray-200"></div>

            <div className="flex justify-center">
              <Timer
                timeLeft={timeLeft}
                totalTime={
                  currentQuestion?.timeLimit || 60
                }
              />
            </div>

            <div className="h-px bg-gray-200"></div>

            <div className="grid grid-cols-2 gap-6 text-center">

              <div>
                <span className="text-2xl font-bold text-emerald-600 block">
                  {currentIndex + 1}
                </span>

                <span className="text-xs text-gray-400">
                  Current Question
                </span>
              </div>

              <div>
                <span className="text-2xl font-bold text-emerald-600 block">
                  {totalQuestions}
                </span>

                <span className="text-xs text-gray-400">
                  Total Questions
                </span>
              </div>

            </div>
          </div>
        </div>

        {/* Right Section */}
        <div className="flex-1 flex flex-col p-4 sm:p-6 md:p-8 relative">

          <h2 className="text-xl sm:text-2xl font-bold text-emerald-600 mb-6">
            AI Smart Interview
          </h2>

          <div className="relative mb-6 bg-gray-50 p-4 sm:p-6 rounded-2xl border border-gray-200 shadow-sm">

            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <p className="text-xs sm:text-sm text-gray-400">
                Question {currentIndex + 1} of{" "}
                {totalQuestions}
              </p>
              {window.speechSynthesis && selectedVoice && (
                <button
                  type="button"
                  onClick={replayQuestion}
                  disabled={!canReplay}
                  className={`min-h-11 px-3 rounded-full inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-emerald-700 hover:bg-emerald-50 transition disabled:opacity-40 disabled:cursor-not-allowed ${FOCUS_RING}`}
                >
                  <FaRedo size={12} aria-hidden="true" /> Replay Question
                </button>
              )}
            </div>

            <div className="text-base sm:text-lg font-semibold text-gray-800 leading-relaxed">
              {currentQuestion?.question ||
                "Waiting for question..."}
            </div>

          </div>

          <textarea
            ref={textareaRef}
            value={displayAnswer}
            onChange={handleAnswerChange}
            onKeyDown={handleAnswerKeyDown}
            maxLength={MAX_ANSWER_LENGTH}
            aria-label="Your answer"
            aria-describedby="answer-hint answer-counter"
            placeholder="Type Your Answer Here..."
            className="flex-1 min-h-40 bg-gray-100 p-4 sm:p-6 rounded-2xl resize-none outline-none border border-gray-200 focus-visible:ring-2 focus-visible:ring-emerald-500 transition text-gray-800"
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
              <span className="truncate">{voiceStatus.label}</span>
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

          {finishFailed ? (
            <div role="alert" className="mt-4 bg-red-50 border border-red-200 p-5 rounded-2xl">
              <p className="text-red-700 font-medium mb-4">
                Your report could not be generated yet. Submitted answers are saved.
              </p>
              <button
                type="button"
                onClick={finishInterview}
                className={`w-full min-h-11 py-3 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 transition ${FOCUS_RING}`}
              >
                Retry Finish
              </button>
            </div>
          ) : !feedback ? (<div className="flex flex-wrap items-center gap-3 sm:gap-4 mt-4">

            <motion.button
              type="button"
              onClick={toggleMic}
              aria-label={isMicOn ? "Mute microphone" : "Turn microphone on"}
              aria-pressed={isMicOn}
              whileTap={{ scale: 0.9 }}
              className={`w-12 h-12 sm:w-14 sm:h-14 shrink-0 flex items-center justify-center rounded-full shadow-lg transition-colors ${FOCUS_RING} ${
                isListening
                  ? "bg-emerald-600"
                  : "bg-black"
              } text-white`}
            >
              {isMicOn ? (
                <FaMicrophone size={20} aria-hidden="true" />
              ) : (
                <FaMicrophoneSlash size={20} aria-hidden="true" />
              )}
            </motion.button>

            <motion.button
              type="button"
              onClick={submitAnswer}
              disabled={!canSubmit}
              aria-busy={isSubmitting}
              whileTap={{ scale: 0.95 }}
              className={`min-h-11 px-5 py-2 rounded-full bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 transition disabled:bg-gray-400 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 ${FOCUS_RING}`}
            >
              {isSubmitting && <ImSpinner2 className="animate-spin" size={14} aria-hidden="true" />}
              {isSubmitting ? "Submitting..." : "Submit Answer"}
            </motion.button>

            {submitFailed && (
              <button
                type="button"
                onClick={handleNext}
                disabled={isAdvancing || isSubmitting}
                className={`min-h-11 px-4 py-2 rounded-full text-sm font-medium text-gray-600 underline hover:text-gray-900 disabled:opacity-50 ${FOCUS_RING}`}
              >
                Skip question
              </button>
            )}

            {onFinish && (
              <motion.button
                type="button"
                onClick={finishInterview}
                disabled={isSubmitting}
                whileTap={{scale: 0.95}}
                className={`ml-auto min-h-11 px-5 py-2 rounded-full bg-gray-200 text-gray-700 text-sm font-medium hover:bg-gray-300 transition
              disabled:bg-gray-500 disabled:cursor-not-allowed ${FOCUS_RING}`}>
                {isSubmitting?"Submitting...":
                "Finish"}
              </motion.button>
            )}

          </div>):(
              <motion.div
              initial={{opacity:0}}
              animate={{opacity:1}}
              className="mt-6 bg-emerald-50 border border-emerald-200 p-5 rounded-2xl shadow-sm"
              >
                <p className="text-emerald-700 font-medium mb-4">
                  {feedback}
                </p>
                <button
                type="button"
                onClick={handleNext}
                disabled={isAdvancing || isSubmitting}
                aria-busy={isAdvancing}
                className={`w-full min-h-11 bg-gradient-to-r from-emerald-600 to-teal-500 text-white py-3
                rounded-xl shadow-md hover:opacity-90 transition flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed ${FOCUS_RING}`}>
                  {isAdvancing ? (
                    <><ImSpinner2 className="animate-spin" size={16} aria-hidden="true" /> Loading...</>
                  ) : (
                    <>Next Question <BsArrowRight size={18} aria-hidden="true"/></>
                  )}
                </button>
              </motion.div>
            )}
        </div>
      </div>
    </div>
  );
}

export default Step2Interview;