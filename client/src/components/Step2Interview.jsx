import { useCallback, useEffect, useRef, useState } from "react";
import femaleVideo from "../assets/Videos/female-ai.mp4?url";
import maleVideo from "../assets/Videos/male-ai.mp4?url";
import Timer from "./Timer.jsx";
import {
  AlertCircle,
  ArrowRight,
  Mic,
  MicOff,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import api from "../api";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Chip } from "@/components/ui/chip";
import { Level } from "@/components/ui/level";
import { LiveDot } from "@/components/ui/live-dot";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

const getSpeechRecognition = () => {
  if (typeof window === "undefined") return null;
  if (window.isSecureContext === false) return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
};

const getMediaRecorderSupported = () => {
  if (typeof window === "undefined") return false;
  if (window.isSecureContext === false) return false;
  return (
    Boolean(navigator?.mediaDevices?.getUserMedia) &&
    typeof window.MediaRecorder !== "undefined"
  );
};

const pickAudioMimeType = () => {
  if (
    typeof window === "undefined" ||
    typeof window.MediaRecorder?.isTypeSupported !== "function"
  ) {
    return "";
  }
  for (const type of [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ]) {
    if (window.MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
};

const getVoiceUnavailableMessage = () =>
  typeof window !== "undefined" && window.isSecureContext === false
    ? "Voice input needs a secure (HTTPS) connection, so it isn't available here. You can type your answer in the box."
    : "Voice input isn't available in this browser. You can type your answer in the box.";

const FATAL_RECOGNITION_ERRORS = ["not-allowed", "audio-capture"];
const MAX_NETWORK_ERRORS = 3;
const RESTART_DELAY_MS = 150;
const NETWORK_RETRY_BASE_MS = 800;
const VOICE_TOAST_ID = "voice-input";
const MAX_ANSWER_LENGTH = 5000;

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
  const [interimTranscript, setInterimTranscript] = useState("");
  const [evaluation, setEvaluation] = useState(null);
  const [isIntroPhase, setIsIntroPhase] = useState(safeInitialIndex === 0);
  const [isMicOn, setIsMicOn] = useState(
    () => Boolean(getSpeechRecognition() || getMediaRecorderSupported()),
  );
  const [micPermissionError, setMicPermissionError] = useState("");
  const [isAIPlaying, setIsAIPlaying] = useState(false);
  const [isVoiceMuted, setIsVoiceMuted] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(safeInitialIndex);
  const [selectedVoice, setSelectedVoice] = useState(null);
  const [voicesReady, setVoicesReady] = useState(
    () => typeof window === "undefined" || !window.speechSynthesis,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [submissionError, setSubmissionError] = useState("");
  const [finishError, setFinishError] = useState("");
  const [voiceGender, setVoiceGender] = useState("female");
  const [subtitle, setSubtitle] = useState("");
  const [isAnswerPhase, setIsAnswerPhase] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [timeLeft, setTimeLeft] = useState(questions[safeInitialIndex]?.timeLimit || 60);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const [finishDialogOpen, setFinishDialogOpen] = useState(false);
  const advanceLockRef = useRef(false);
  const [voiceSupported] = useState(
    () => Boolean(getSpeechRecognition() || getMediaRecorderSupported()),
  );
  const [voiceMode, setVoiceMode] = useState(() =>
    getSpeechRecognition() ? "speech" : "recorder",
  );

  const recognitionRef = useRef(null);
  const videoRef = useRef(null);
  const isAIPlayingRef = useRef(false);
  const isMicOnRef = useRef(
    Boolean(getSpeechRecognition() || getMediaRecorderSupported()),
  );
  const voiceModeRef = useRef(getSpeechRecognition() ? "speech" : "recorder");
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recorderMimeRef = useRef("");
  const recorderStopPromiseRef = useRef(null);
  const isMountedRef = useRef(true);
  const isVoiceMutedRef = useRef(false);
  const speechTokenRef = useRef(0);
  const suppressRestartRef = useRef(false);
  const answerRef = useRef("");
  const interimRef = useRef("");
  const isSubmittingRef = useRef(false);
  const evaluationRef = useRef(null);
  const restartTimerRef = useRef(null);
  const networkErrorsRef = useRef(0);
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
  const speechRecognitionSupported = voiceSupported;
  const videoSource = voiceGender === "male" ? maleVideo : femaleVideo;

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

  const commitInterim = useCallback(() => {
    const pending = interimRef.current.trim();
    if (!pending) return;
    updateAnswer(joinText(answerRef.current, pending));
    updateInterim("");
  }, [updateAnswer, updateInterim]);

  const releaseMediaStream = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  const stopRecorder = useCallback(
    async ({ transcribe = true } = {}) => {
      const recorder = mediaRecorderRef.current;
      if (!recorder) {
        releaseMediaStream();
        return answerRef.current;
      }

      const stopPromise = recorderStopPromiseRef.current;
      if (recorder.state === "recording" || recorder.state === "paused") {
        try {
          recorder.stop();
        } catch {
          // Recorder may already be inactive
        }
      }

      if (stopPromise) {
        await stopPromise;
      }

      mediaRecorderRef.current = null;
      recorderStopPromiseRef.current = null;
      releaseMediaStream();
      setIsListening(false);

      const chunks = audioChunksRef.current;
      audioChunksRef.current = [];

      if (!transcribe || !chunks.length || !isMountedRef.current) {
        return answerRef.current;
      }

      const mimeType = recorderMimeRef.current || "audio/webm";
      const blob = new Blob(chunks, { type: mimeType });
      if (blob.size < 256) {
        return answerRef.current;
      }

      const ext = mimeType.includes("mp4")
        ? "m4a"
        : mimeType.includes("ogg")
          ? "ogg"
          : "webm";

      setIsTranscribing(true);
      try {
        const formData = new FormData();
        formData.append("audio", blob, `answer.${ext}`);
        const { data } = await api.post("/api/interview/transcribe", formData, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        const transcript = typeof data?.transcript === "string" ? data.transcript.trim() : "";
        if (transcript && !ignoreResultsRef.current && isMountedRef.current) {
          const next = joinText(answerRef.current, transcript);
          updateAnswer(next);
          return next;
        }
      } catch (error) {
        if (isMountedRef.current) {
          toast.error(
            error.response?.data?.message ||
              "Could not transcribe audio. You can type your answer in the box.",
            { id: VOICE_TOAST_ID, duration: 6000 },
          );
        }
      } finally {
        if (isMountedRef.current) {
          setIsTranscribing(false);
        }
      }

      return answerRef.current;
    },
    [releaseMediaStream, updateAnswer],
  );

  const startRecorder = useCallback(async () => {
    if (
      !getMediaRecorderSupported() ||
      mediaRecorderRef.current?.state === "recording" ||
      isAIPlayingRef.current ||
      !isMicOnRef.current ||
      !isAnswerPhaseRef.current
    ) {
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (
        !isMountedRef.current ||
        isAIPlayingRef.current ||
        !isMicOnRef.current ||
        !isAnswerPhaseRef.current
      ) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      mediaStreamRef.current = stream;
      const mimeType = pickAudioMimeType();
      recorderMimeRef.current = mimeType;
      const recorder = mimeType
        ? new window.MediaRecorder(stream, { mimeType })
        : new window.MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };
      recorderStopPromiseRef.current = new Promise((resolve) => {
        recorder.onstop = () => resolve();
      });

      mediaRecorderRef.current = recorder;
      recorder.start(500);
      setMicPermissionError("");
      setIsListening(true);
    } catch (error) {
      const isNotFound =
        error?.name === "NotFoundError" || error?.name === "DevicesNotFoundError";
      const message = isNotFound
        ? "No microphone was found, so voice input isn't available. You can type your answer in the box."
        : "Microphone access is blocked, so voice input isn't available. You can type your answer in the box.";
      isMicOnRef.current = false;
      setIsMicOn(false);
      setIsListening(false);
      setMicPermissionError(message);
      toast.info(message, { id: VOICE_TOAST_ID, duration: 8000 });
    }
  }, []);

  const stopMic = useCallback(
    ({ transcribe = false } = {}) => {
      if (voiceModeRef.current === "recorder") {
        return stopRecorder({ transcribe });
      }
      if (recognitionRef.current) {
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
      return Promise.resolve(answerRef.current);
    },
    [stopRecorder],
  );

  const startMic = useCallback(() => {
    if (isAIPlayingRef.current || !isMicOnRef.current || !isAnswerPhaseRef.current) {
      return;
    }

    ignoreResultsRef.current = false;

    if (voiceModeRef.current === "recorder") {
      void startRecorder();
      return;
    }

    if (recognitionRef.current) {
      suppressRestartRef.current = false;
      try {
        recognitionRef.current.start();
        setIsListening(true);
      } catch (error) {
        if (error?.name !== "InvalidStateError") {
          console.warn("Speech recognition could not start:", error);
        }
      }
    }
  }, [startRecorder]);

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

  useEffect(() => {
    isMountedRef.current = true;
    const SpeechRecognition = getSpeechRecognition();

    if (!SpeechRecognition) {
      if (getMediaRecorderSupported()) {
        voiceModeRef.current = "recorder";
        return () => {
          isMountedRef.current = false;
          void stopRecorder({ transcribe: false });
          toast.dismiss(VOICE_TOAST_ID);
        };
      }

      toast.info(getVoiceUnavailableMessage(), { id: VOICE_TOAST_ID, duration: 8000 });
      return () => {
        isMountedRef.current = false;
      };
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;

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

    const switchToRecorderFallback = () => {
      if (!getMediaRecorderSupported()) {
        return false;
      }

      suppressRestartRef.current = true;
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      try {
        recognition.abort();
      } catch {
        // Already stopped
      }

      voiceModeRef.current = "recorder";
      setVoiceMode("recorder");
      setMicPermissionError("");
      setIsListening(false);

      toast.info(
        "Live speech service lost connection — switched to audio recording. Speak, then tap mic or Submit to transcribe.",
        { id: VOICE_TOAST_ID, duration: 7000 },
      );

      if (isMicOnRef.current && !isAIPlayingRef.current && isAnswerPhaseRef.current) {
        void startRecorder();
      }
      return true;
    };

    recognition.onstart = () => {
      setIsListening(true);
      setMicPermissionError("");
    };

    recognition.onresult = (event) => {
      if (ignoreResultsRef.current) return;
      networkErrorsRef.current = 0;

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
      if (error === "no-speech" || error === "aborted") return;

      console.warn("Speech recognition error:", error);

      if (FATAL_RECOGNITION_ERRORS.includes(error)) {
        disableVoiceInput(
          error === "audio-capture"
            ? "No microphone was found, so voice input isn't available. You can type your answer in the box."
            : "Microphone access is blocked, so voice input isn't available. You can type your answer in the box.",
        );
        return;
      }

      if (error === "service-not-allowed") {
        if (!switchToRecorderFallback()) {
          disableVoiceInput(
            "Speech recognition service isn't allowed here. You can type your answer in the box.",
          );
        }
        return;
      }

      if (error === "network") {
        networkErrorsRef.current += 1;
        if (networkErrorsRef.current >= MAX_NETWORK_ERRORS) {
          if (!switchToRecorderFallback()) {
            disableVoiceInput(
              "Voice input keeps losing its connection. You can type your answer in the box.",
            );
          }
          return;
        }
      }
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
      commitInterim();

      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }

      if (voiceModeRef.current !== "speech" || !canRestart()) return;

      const delay =
        networkErrorsRef.current > 0
          ? NETWORK_RETRY_BASE_MS * 2 ** (networkErrorsRef.current - 1)
          : RESTART_DELAY_MS;

      restartTimerRef.current = setTimeout(() => {
        restartTimerRef.current = null;
        if (voiceModeRef.current !== "speech" || !canRestart()) return;
        try {
          recognition.start();
        } catch (error) {
          if (error?.name !== "InvalidStateError") {
            console.warn("Speech recognition could not restart:", error);
          }
        }
      }, delay);
    };

    recognitionRef.current = recognition;

    return () => {
      isMountedRef.current = false;
      suppressRestartRef.current = true;
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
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
      void stopRecorder({ transcribe: false });
      toast.dismiss(VOICE_TOAST_ID);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

      submitLockRef.current = true;
      let transcribedAnswer = answerRef.current;

      if (voiceModeRef.current === "recorder" && mediaRecorderRef.current?.state === "recording") {
        transcribedAnswer = await stopMic({ transcribe: true });
      }

      const pendingSpeech = interimRef.current.trim();
      const finalAnswer = pendingSpeech
        ? joinText(transcribedAnswer, pendingSpeech)
        : transcribedAnswer;

      if (!allowEmpty && !finalAnswer.trim()) {
        submitLockRef.current = false;
        if (voiceModeRef.current === "recorder") {
          toast.info(
            "No speech was detected in that recording. Try speaking again or type your answer.",
            { id: VOICE_TOAST_ID, duration: 5000 },
          );
          if (isMicOnRef.current && isAnswerPhaseRef.current) {
            startMic();
          }
        }
        return;
      }

      ignoreResultsRef.current = true;

      if (pendingSpeech) {
        updateAnswer(finalAnswer);
        updateInterim("");
      }

      setAnswerPhase(false);
      await stopMic({ transcribe: false });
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
    [currentIndex, currentQuestion, interviewId, setAnswerPhase, startMic, stopMic, updateAnswer, updateInterim],
  );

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

  const toggleMic = async () => {
    if (!speechRecognitionSupported) {
      toast.info(getVoiceUnavailableMessage(), { id: VOICE_TOAST_ID, duration: 8000 });
      return;
    }
    if (isMicOn) {
      isMicOnRef.current = false;
      setIsMicOn(false);
      await stopMic({ transcribe: voiceModeRef.current === "recorder" });
    } else {
      setMicPermissionError("");
      if (voiceModeRef.current === "speech" && !recognitionRef.current) {
        toast.info(getVoiceUnavailableMessage(), { id: VOICE_TOAST_ID, duration: 8000 });
        return;
      }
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
    setFinishDialogOpen(false);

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

  const handleAnswerChange = (e) => {
    const value = e.target.value;
    const interim = interimRef.current;

    if (interim) {
      for (const suffix of [` ${interim}`, interim]) {
        if (value.endsWith(suffix)) {
          updateAnswer(value.slice(0, value.length - suffix.length));
          return;
        }
      }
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
    !isTranscribing &&
    !isAIPlaying &&
    isAnswerPhase &&
    (Boolean((answer + " " + interimTranscript).trim()) ||
      (voiceMode === "recorder" && isListening));

  const answerLength = displayAnswer.length;
  const counterTone =
    answerLength >= MAX_ANSWER_LENGTH
      ? "text-destructive font-semibold"
      : answerLength >= MAX_ANSWER_LENGTH * 0.9
        ? "text-primary font-semibold"
        : "text-muted-foreground";

  let voiceStatusLabel = "Mic ready";
  if (!voiceSupported) {
    voiceStatusLabel = "Voice unavailable — type your answer";
  } else if (isTranscribing) {
    voiceStatusLabel = "Transcribing audio…";
  } else if (isAIPlaying) {
    voiceStatusLabel = "AI speaking — mic paused";
  } else if (!isMicOn) {
    voiceStatusLabel = "Microphone muted";
  } else if (isListening && voiceMode === "recorder") {
    voiceStatusLabel = "Recording — tap mic or Submit to transcribe";
  } else if (isListening) {
    voiceStatusLabel = "Listening — speak clearly";
  }

  const handleAnswerKeyDown = (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (canSubmit) submitAnswer(false);
    }
  };

  const progressPercent = Math.round(((currentIndex + 1) / totalQuestions) * 100);
  const difficultyValue = currentQuestion?.difficulty?.toLowerCase();
  const validDifficulty =
    difficultyValue === "easy" || difficultyValue === "medium" || difficultyValue === "hard"
      ? difficultyValue
      : null;

  return (
    <div className="wrap py-6 sm:py-8">
      <div className="grid gap-6 lg:grid-cols-[340px_1fr] lg:items-start">
        {/* Left column: AI interviewer & session telemetry */}
        <aside className="space-y-4">
          <div className="aspect-video w-full overflow-hidden rounded-[var(--radius-lg)] border border-border bg-black shadow-[var(--shadow-md)]">
            <video
              src={videoSource}
              key={videoSource}
              ref={videoRef}
              muted
              loop
              playsInline
              preload="auto"
              className="h-full w-full object-cover"
            />
          </div>

          {subtitle && (
            <div className="rounded-[var(--radius-md)] border border-border bg-[var(--surface-elevated)] p-3.5 text-xs leading-relaxed text-foreground shadow-[var(--shadow-sm)]">
              {subtitle}
            </div>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border pb-4">
              <CardTitle>Session status</CardTitle>
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                data-silent=""
                onClick={toggleVoiceMute}
                aria-label={isVoiceMuted ? "Unmute AI voice" : "Mute AI voice"}
                title={isVoiceMuted ? "Unmute AI voice" : "Mute AI voice"}
              >
                {isVoiceMuted ? (
                  <VolumeX className="size-3.5" aria-hidden="true" />
                ) : (
                  <Volume2 className="size-3.5" aria-hidden="true" />
                )}
              </Button>
            </CardHeader>

            <CardContent className="space-y-5 pt-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">State</span>
                {isAIPlaying ? (
                  <Badge variant="outline">AI speaking</Badge>
                ) : isListening ? (
                  <LiveDot label={voiceMode === "recorder" ? "Recording" : "Listening"} />
                ) : isAnswerPhase ? (
                  <Badge variant="default">Your turn</Badge>
                ) : (
                  <Badge variant="secondary">Preparing</Badge>
                )}
              </div>

              <Timer timeLeft={timeLeft} totalTime={currentQuestion?.timeLimit || 60} />

              <div className="grid grid-cols-2 gap-4 border-t border-border pt-4 text-center">
                <div>
                  <span className="block text-2xl font-semibold tracking-[-0.02em] tabular-nums text-foreground">
                    {currentIndex + 1}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">
                    Current
                  </span>
                </div>
                <div>
                  <span className="block text-2xl font-semibold tracking-[-0.02em] tabular-nums text-foreground">
                    {totalQuestions}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">
                    Total
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </aside>

        {/* Right column: Question, Answer workspace, Evaluation */}
        <section className="space-y-5">
          {/* Header & Progress */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 break-words font-heading text-xl font-semibold tracking-[-0.018em] text-foreground sm:text-2xl">
                {interviewData?.role || "AI Mock Interview"}
              </h1>
              {interviewData?.mode && <Chip>{interviewData.mode}</Chip>}
            </div>

            {(isIntroPhase || isAIPlaying) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-silent=""
                onClick={handleSkipIntroOrSpeech}
              >
                <SkipForward className="size-3.5" aria-hidden="true" />
                {isIntroPhase ? "Skip intro" : "Start answering now"}
              </Button>
            )}
          </div>

          <Progress value={progressPercent} className="h-1.5" />

          {/* Prominent Question Card */}
          <Card className={`bg-card${isAnswerPhase && !evaluation ? " beam" : ""}`}>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
              <span className="text-xs font-medium tabular-nums text-primary">
                Question {currentIndex + 1} of {totalQuestions}
              </span>
              {validDifficulty && <Level level={validDifficulty} />}
            </CardHeader>
            <CardContent>
              <p className="break-words font-heading text-base font-semibold leading-relaxed tracking-[-0.01em] text-foreground sm:text-lg">
                {isIntroPhase
                  ? "Welcome! Preparing your first question…"
                  : currentQuestion?.question || "Waiting for question…"}
              </p>
            </CardContent>
          </Card>

          {/* Answer Input OR Evaluation */}
          {!evaluation ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="candidate-answer"
                    className="text-[13px] font-medium text-foreground"
                  >
                    Your answer
                  </label>
                  <span className="text-xs text-muted-foreground">
                    {isListening
                      ? "Speak now or edit text directly"
                      : "Type your response or enable the microphone"}
                  </span>
                </div>

                <Textarea
                  id="candidate-answer"
                  data-silent=""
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
                      : "Type your answer here or use the microphone below…"
                  }
                  className="min-h-44 border border-border bg-card p-4 text-sm leading-relaxed focus-visible:border-primary"
                />

                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span
                    role="status"
                    className="inline-flex items-center gap-2 min-w-0 font-medium text-muted-foreground"
                  >
                    {isListening ? (
                      <LiveDot label={micPermissionError || voiceStatusLabel} />
                    ) : (
                      <span className="truncate">{micPermissionError || voiceStatusLabel}</span>
                    )}
                  </span>

                  <span className="shrink-0 font-mono tabular-nums">
                    <span id="answer-hint" className="hidden sm:inline text-muted-foreground mr-3">
                      Ctrl+Enter to submit
                    </span>
                    <span id="answer-counter" className={counterTone}>
                      {answerLength} / {MAX_ANSWER_LENGTH}
                    </span>
                  </span>
                </div>
              </div>

              {/* Action Controls */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  type="button"
                  data-silent=""
                  variant={isListening ? "destructive" : "outline"}
                  size="lg"
                  onClick={toggleMic}
                  disabled={!speechRecognitionSupported || isSubmitting || isTranscribing}
                  aria-label={isMicOn ? "Mute microphone" : "Turn microphone on"}
                  aria-pressed={isMicOn}
                >
                  {isMicOn && speechRecognitionSupported ? (
                    <Mic className="size-4" aria-hidden="true" />
                  ) : (
                    <MicOff className="size-4" aria-hidden="true" />
                  )}
                  {isListening ? "Stop mic" : isMicOn ? "Mic on" : "Mic off"}
                </Button>

                <Button
                  type="button"
                  data-silent=""
                  size="lg"
                  onClick={() => submitAnswer(false)}
                  disabled={!canSubmit}
                >
                  {(isSubmitting || isTranscribing) && <Spinner className="size-4" />}
                  {isTranscribing
                    ? "Transcribing…"
                    : isSubmitting
                      ? "Evaluating…"
                      : "Submit answer"}
                </Button>

                <Button
                  type="button"
                  data-silent=""
                  variant="ghost"
                  size="lg"
                  onClick={() => submitAnswer(true)}
                  disabled={isSubmitting || isAIPlaying || !isAnswerPhase}
                  className="text-muted-foreground"
                >
                  <SkipForward className="size-4" aria-hidden="true" />
                  Skip question
                </Button>

                {onFinish && (
                  <AlertDialog open={finishDialogOpen} onOpenChange={setFinishDialogOpen}>
                    <AlertDialogTrigger
                      render={
                        <Button
                          type="button"
                          data-silent=""
                          variant="ghost"
                          size="lg"
                          disabled={isSubmitting}
                          className="sm:ml-auto text-muted-foreground hover:text-destructive"
                        />
                      }
                    >
                      Finish early
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Finish interview early?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Unanswered questions will be marked as unanswered and your final report
                          will be generated from the responses submitted so far.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Continue interview</AlertDialogCancel>
                        <AlertDialogAction onClick={finishInterview}>
                          {isSubmitting ? "Finishing…" : "Finish & view report"}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>

              {submissionError && (
                <Alert variant="destructive" role="alert">
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    <span>{submissionError}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => submitAnswer(!displayAnswer.trim())}
                      disabled={isSubmitting}
                    >
                      Retry
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              {finishError && (
                <Alert variant="destructive" role="alert">
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    <span>{finishError}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={finishInterview}
                      disabled={isSubmitting}
                    >
                      Retry finish
                    </Button>
                  </AlertDescription>
                </Alert>
              )}
            </div>
          ) : (
            <Card className="reveal ring-1 ring-primary/40">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
                <CardTitle>AI evaluation</CardTitle>
                {evaluation.score != null && (
                  <Badge variant="default" className="font-mono tabular-nums">
                    Score: {evaluation.score}/10
                  </Badge>
                )}
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                <p className="break-words text-sm leading-relaxed text-foreground">{evaluation.feedback}</p>

                {evaluation.strengths?.length > 0 && (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    <span className="font-semibold text-foreground">Strengths: </span>
                    {evaluation.strengths.join(" · ")}
                  </p>
                )}

                {evaluation.suggestions?.length > 0 && (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    <span className="font-semibold text-foreground">Tip: </span>
                    {evaluation.suggestions[0]}
                  </p>
                )}

                {finishError && (
                  <Alert variant="destructive" role="alert">
                    <AlertCircle className="size-4" aria-hidden="true" />
                    <AlertDescription>{finishError}</AlertDescription>
                  </Alert>
                )}

                <Button
                  type="button"
                  size="lg"
                  onClick={handleNext}
                  disabled={isAdvancing || isSubmitting}
                  aria-busy={isAdvancing || isSubmitting}
                  className="w-full"
                >
                  {(isSubmitting || isAdvancing) && <Spinner className="size-4" />}
                  {isSubmitting
                    ? "Generating report…"
                    : isAdvancing
                      ? "Loading…"
                      : currentIndex + 1 >= questions.length
                        ? "Finish & view report"
                        : "Next question"}
                  {!isSubmitting && !isAdvancing && (
                    <ArrowRight className="size-4" aria-hidden="true" />
                  )}
                </Button>
              </CardContent>
            </Card>
          )}
        </section>
      </div>
    </div>
  );
}

export default Step2Interview;
