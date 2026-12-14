import React, { useState } from "react";
import { motion } from "motion/react";
import {
  FaUserTie,
  FaBriefcase,
  FaFileUpload,
  FaMicrophoneAlt,
  FaChartLine,
  FaTimes,
  FaCheckCircle,
} from "react-icons/fa";
import api from "../api";
import { useSelector, useDispatch } from "react-redux";
import { setUserData } from "../redux/userSlice";
// Must match the contract enforced by POST /api/interview/generate-question.
const MAX_LIST_ITEMS = 15;
const MAX_TEXT_LENGTH = 100;

// analyzeResume already returns data within these limits, but the value reaching
// here is whatever that response held, so clean it before sending rather than
// letting the API 400.
const toCleanList = (value) =>
  (Array.isArray(value) ? value : [])
    .filter((item) => typeof item === "string")
    .map((item) => item.trim().slice(0, MAX_TEXT_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_LIST_ITEMS);

const MODES = [
  { id: "Technical", label: "Technical", icon: FaBriefcase },
  { id: "Behavioral", label: "Behavioral", icon: FaUserTie },
  { id: "System Design", label: "System Design", icon: FaChartLine },
];

function Step1SetUp({ onStart }) {
  const [loading, setLoading] = useState(false);
  const {userData}= useSelector((state)=>state.user);
  const dispatch = useDispatch();
  const requestIdRef = React.useRef(null);
  const [role, setRole] = useState("");
  const [experience, setExperience] = useState("");
  const [mode, setMode] = useState("Technical");
  const [errors, setErrors] = useState({});
  // Resume first: manual entry is the opt-out path
  const [isManual, setIsManual] = useState(false);
  const [skillsInput, setSkillsInput] = useState("");

  const [resumeFile, setResumeFile] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [fileError, setFileError] = useState("");

  const handleModeKeyDown = (e) => {
    const currentIndex = MODES.findIndex((m) => m.id === mode);
    let nextIndex = currentIndex;

    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIndex = (currentIndex + 1) % MODES.length;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIndex = (currentIndex - 1 + MODES.length) % MODES.length;
    } else {
      return;
    }

    e.preventDefault();
    const nextMode = MODES[nextIndex];
    setMode(nextMode.id);

    setTimeout(() => {
      const nextButton = document.getElementById(`mode-option-${nextMode.id}`);
      if (nextButton) {
        nextButton.focus();
      }
    }, 0);
  };
  const [analysisStatus, setAnalysisStatus] = useState(null); // null | "success" | "error"
  const [analysisError, setAnalysisError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);

  const uploadTriggerRef = React.useRef(null);
  const modalRef = React.useRef(null);
  const closeBtnRef = React.useRef(null);

  const closeUploadModal = () => {
    setIsUploadOpen(false);
    setAnalysisStatus(null);
    setAnalysisError("");
  };

  const previousFocusRef = React.useRef(null);

  React.useEffect(() => {
    if (!isUploadOpen) return;
    previousFocusRef.current = document.activeElement;

    setTimeout(() => {
      if (modalRef.current) {
        const focusables = modalRef.current.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length > 0) {
          focusables[0].focus();
        }
      }
    }, 50);

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        closeUploadModal();
        return;
      }
      if (e.key === "Tab" && modalRef.current) {
        const focusables = Array.from(
          modalRef.current.querySelectorAll(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first) {
            last.focus();
            e.preventDefault();
          }
        } else {
          if (document.activeElement === last) {
            first.focus();
            e.preventDefault();
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocusRef.current) {
        previousFocusRef.current.focus();
      }
    };
  }, [isUploadOpen]);

  const MAX_FILE_SIZE = 5 * 1024 * 1024;
  const parseSkills = (value) => toCleanList(value.split(",")).filter((v, i, a) => a.indexOf(v) === i);
  const resumeActive = !isManual && Boolean(analysisResult);
  // Details appear once a resume was analysed (to review) or in manual mode
  const showDetails = isManual || resumeActive;
  const hasEnoughCredits = (userData?.credits ?? 0) >= 50;

  const handleSelectFile = (file) => {
    if (!file) return;
    const isPdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      setAnalysisStatus("error");
      setAnalysisError("Only PDF files are allowed.");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setAnalysisStatus("error");
      setAnalysisError("File exceeds the 5MB size limit.");
      return;
    }
    setAnalysisStatus(null);
    setAnalysisError("");
    setAnalysisResult(null);
    setResumeFile(file);
    requestIdRef.current = null;
  };

  const validate = () => {
    const newErrors = {};
    if (!role.trim()) {
      newErrors.role = "Role is required";
    } else if (role.length > 100) {
      newErrors.role = "Role must be under 100 characters";
    }
    if (!experience.trim()) {
      newErrors.experience = "Experience level is required";
    } else if (experience.length > 100) {
      newErrors.experience = "Experience level must be under 100 characters";
    }
    if (isManual && parseSkills(skillsInput).length === 0) {
      newErrors.skills = "Add at least one skill or topic";
    } else if (skillsInput.split(",").map((v) => v.trim()).filter(Boolean).length > MAX_LIST_ITEMS) {
      newErrors.skills = `Add up to ${MAX_LIST_ITEMS} skills or topics`;
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // Mirrors the server: PDF only, 5 MB max
  const MAX_RESUME_BYTES = 5 * 1024 * 1024;
  const formatSize = (bytes) =>
    bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  const handleUploadResume = async () => {
    if (!resumeFile || analyzing) return;
    setAnalyzing(true);
    setAnalysisStatus(null);
    setAnalysisError("");
    try {
      const formData = new FormData();
      formData.append("resume", resumeFile);
      const response = await api.post("/api/interview/resume", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setAnalysisResult(response.data);
      const r = response.data?.role;
      const e = response.data?.experience;
      if (r && String(r).trim()) setRole(r);
      if (e && String(e).trim()) setExperience(e);
      setSkillsInput(toCleanList(response.data?.skills).join(", "));
      requestIdRef.current = null;
      setAnalysisStatus("success");
      setTimeout(() => {
        setIsUploadOpen(false);
      }, 1300);
    } catch (error) {
      console.error("Resume analysis failed:", error);
      setAnalysisStatus("error");
      setAnalysisError(
        error.response?.data?.message || "Failed to analyze resume. Please try again."
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleStart = async () => {
    if (!validate()) return;
    if (!hasEnoughCredits) {
      setErrors({ submit: "Not enough credits. At least 50 credits are required to start an interview." });
      return;
    }
    setLoading(true);
    setErrors({});
    try {
      // Resume data is only sent when that path is active; manual entries
      // go through the same endpoint with the resume fields left empty.
      const resumeText = resumeActive ? analysisResult?.resumeText || "" : "";
      const resumeId = resumeActive ? analysisResult?.resumeId || undefined : undefined;
      const skills = parseSkills(skillsInput);
      const projects = resumeActive ? toCleanList(analysisResult?.projects) : [];
      requestIdRef.current ||= crypto.randomUUID();
      const result = await api.post(
        "/api/interview/generate-question",
        { role, experience, mode, resumeText, resumeId, skills, projects, requestId: requestIdRef.current }
      );
      if (userData) {
        dispatch(setUserData({ ...userData, credits: result.data.creditLeft }));
      }
      requestIdRef.current = null;
      setLoading(false);
      onStart(result.data);
    } catch (error) {
      setErrors({
        submit:
          error.response?.data?.message ||
          "Could not start the interview. Please try again.",
      });
      setLoading(false);
    }
  };
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.6 }}
      className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-100 dark:from-gray-950 via-gray-50 dark:via-gray-900 to-emerald-50/80 dark:to-emerald-950/60 px-4 py-6 sm:px-6"
    >
      <div className="w-full max-w-5xl bg-white dark:bg-gray-900 rounded-3xl shadow-2xl shadow-emerald-900/5 ring-1 ring-black/5 dark:ring-white/10 grid md:grid-cols-[0.85fr_1.15fr] overflow-hidden">
        <motion.div
          initial={{ x: -80, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ duration: 0.7 }}
          className="relative isolate overflow-hidden bg-gradient-to-br from-emerald-600 via-emerald-500 to-green-600 p-6 lg:p-10 flex flex-col justify-between text-white"
        >
          <div
            aria-hidden
            className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-20 -left-10 h-64 w-64 rounded-full bg-green-300/20 blur-3xl"
          />

          <div className="relative">
            <span className="inline-flex w-fit items-center gap-2 rounded-full bg-white/15 backdrop-blur-sm px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.15em]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
              AI-Powered
            </span>

            <h2 className="mt-7 text-2xl sm:text-3xl font-bold leading-[1.15] tracking-tight">
              Start Your AI Interview
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-emerald-50/90 max-w-md">
              Practice real interview scenarios powered by AI. Improve
              communication, technical skills, and confidence.
            </p>
          </div>

          <div className="relative mt-8 space-y-3 w-full">
            {[
              {
                icon: <FaUserTie className="text-emerald-600 dark:text-emerald-400 text-lg" />,
                text: "Choose Role & Experience",
              },
              {
                icon: <FaMicrophoneAlt className="text-emerald-600 dark:text-emerald-400 text-lg" />,
                text: "Smart Voice Interview",
              },
              {
                icon: <FaChartLine className="text-emerald-600 dark:text-emerald-400 text-lg" />,
                text: "Performance Analysis",
              },
            ].map((item, index) => (
              <motion.div
                key={index}
                initial={{ y: 30, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ duration: 0.3 + index * 0.15 }}
                whileHover={{ scale: 1.02 }}
                className="flex items-center gap-4 rounded-2xl bg-white/95 dark:bg-gray-900/90 p-4 shadow-lg shadow-emerald-900/10"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/40">
                  {item.icon}
                </span>
                <span className="text-[15px] text-gray-700 dark:text-gray-300 font-medium">
                  {item.text}
                </span>
              </motion.div>
            ))}
          </div>
        </motion.div>

        <motion.div
          initial={{ x: 80, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ duration: 0.7, delay: 0.1 }}
          className="p-6 lg:p-10 bg-white dark:bg-gray-900 overflow-y-auto"
        >
          <div className="mb-6">
            <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.15em] text-emerald-600 dark:text-emerald-400">
              <span className="h-px w-6 bg-emerald-500" />
              Step 1 of 3
            </span>
            <h2 className="mt-3 text-2xl lg:text-3xl font-bold tracking-tight text-gray-900 dark:text-gray-100">
              Interview Setup
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-500 dark:text-gray-400">
              Configure your session and let's get you interview-ready.
            </p>
          </div>

          <div className="space-y-5">
            {!isManual && (
              <>
            <div>
              <label htmlFor="resume-upload-trigger" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Resume (PDF)
              </label>
              <div className="flex gap-2">
                <button
                  id="resume-upload-trigger"
                  ref={uploadTriggerRef}
                  type="button"
                  onClick={() => setIsUploadOpen(true)}
                  className="flex-1 flex items-center gap-3 px-4 py-3 border rounded-xl text-left cursor-pointer transition-colors border-gray-200 dark:border-gray-700 hover:border-emerald-500 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/40 focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-500"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 dark:bg-emerald-950/40">
                    <FaFileUpload className="text-emerald-600 dark:text-emerald-400" />
                  </span>
                  <span
                    className={`truncate font-medium ${
                      resumeFile ? "text-gray-800 dark:text-gray-100" : "text-gray-500 dark:text-gray-400"
                    }`}
                  >
                    {resumeFile ? `${resumeFile.name} · ${formatSize(resumeFile.size)}` : "Upload your resume (PDF) to auto-fill everything"}
                  </span>
                </button>
                {resumeFile && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setResumeFile(null);
                      setFileError("");
                      setAnalysisResult(null);
                      setAnalysisStatus(null);
                    }}
                    aria-label="Remove selected resume"
                    className="min-h-11 min-w-11 px-4 py-3 border border-red-200 dark:border-red-900 hover:border-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-500 dark:text-red-400 rounded-xl transition focus:outline-none focus-visible:ring-4 focus-visible:ring-red-500/25 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <FaTimes size={18} />
                  </button>
                )}
              </div>
            </div>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setIsManual((v) => !v);
                setErrors({});
                requestIdRef.current = null;
              }}
              className="w-full min-h-11 rounded-xl px-4 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              {isManual
                ? "Upload a resume instead"
                : "Continue without resume — fill details manually"}
            </button>
            {showDetails && (
              <>
            <div className="relative">
              <label htmlFor="target-role" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Target Role <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <div className="relative">
                <FaBriefcase className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 text-lg" />
                <input
                  id="target-role"
                  type="text"
                  maxLength={100}
                  placeholder="e.g., Frontend Developer, DevOps Engineer"
                  value={role}
                  onChange={(e) => {
                    setRole(e.target.value);
                    requestIdRef.current = null;
                  }}
                  onBlur={() => validate()}
                  className={`w-full pl-11 pr-4 py-3 text-gray-800 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 border rounded-xl focus:ring-4 focus:ring-emerald-500/15 focus:border-emerald-500 outline-none transition ${errors.role ? "border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30" : "border-gray-200 dark:border-gray-700"
                    }`}
                />
              </div>
              {errors.role && (
                <p className="mt-1.5 text-sm text-red-500 dark:text-red-400" role="alert">{errors.role}</p>
              )}
            </div>

            <div>
              <label htmlFor="experience-level" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Experience Level <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <div className="relative">
                <FaBriefcase className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 text-lg" />
                <input
                  id="experience-level"
                  type="text"
                  maxLength={100}
                  placeholder="e.g., 3 years, Senior, Mid-level"
                  value={experience}
                  onChange={(e) => {
                    setExperience(e.target.value);
                    requestIdRef.current = null;
                  }}
                  onBlur={() => validate()}
                  className={`w-full pl-11 pr-4 py-3 text-gray-800 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 border rounded-xl focus:ring-4 focus:ring-emerald-500/15 focus:border-emerald-500 outline-none transition ${errors.experience
                      ? "border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30"
                      : "border-gray-200 dark:border-gray-700"
                    }`}
                />
              </div>
              {errors.experience && (
                <p className="mt-1.5 text-sm text-red-500 dark:text-red-400" role="alert">{errors.experience}</p>
              )}
            </div>

            <div>
              <label htmlFor="skills-topics" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Skills / Topics {isManual ? <span className="text-red-500 dark:text-red-400">*</span> : <span className="text-gray-400 font-normal">(optional)</span>}
              </label>
              <input
                id="skills-topics"
                type="text"
                placeholder="e.g., React, Node.js, System Design (comma separated)"
                value={skillsInput}
                onChange={(e) => {
                  setSkillsInput(e.target.value);
                  requestIdRef.current = null;
                }}
                onBlur={() => validate()}
                aria-invalid={Boolean(errors.skills)}
                className={`w-full px-4 py-3 text-gray-800 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 bg-white dark:bg-gray-900 border rounded-xl focus:ring-4 focus:ring-emerald-500/15 focus:border-emerald-500 outline-none transition ${errors.skills ? "border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30" : "border-gray-200 dark:border-gray-700"}`}
              />
              {errors.skills && (
                <p className="mt-1.5 text-sm text-red-500 dark:text-red-400" role="alert">{errors.skills}</p>
              )}
            </div>
              </>
            )}

            <div>
              <span id="interview-mode-label" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Interview Mode <span className="text-red-500 dark:text-red-400">*</span>
              </span>
              <div
                className="grid grid-cols-3 gap-2 sm:gap-3"
                role="radiogroup"
                aria-label="Interview Mode"
                onKeyDown={handleModeKeyDown}
              >
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    id={`mode-option-${m.id}`}
                    type="button"
                    onClick={() => {
                      setMode(m.id);
                      requestIdRef.current = null;
                    }}
                    role="radio"
                    aria-checked={mode === m.id}
                    tabIndex={mode === m.id ? 0 : -1}
                    className={`min-w-0 min-h-11 p-3 sm:p-4 rounded-xl border-2 text-center transition-all duration-200 flex flex-col items-center gap-2 sm:gap-2.5 focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-500 ${mode === m.id
                        ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 shadow-sm"
                        : "border-gray-200 dark:border-gray-700 hover:border-emerald-300 text-gray-600 dark:text-gray-400"
                      }`}
                  >
                    <m.icon className="text-xl" />
                    <span className="font-medium text-xs sm:text-sm max-w-full break-words">{m.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          {analysisStatus === "success" && analysisResult && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-gray-50 dark:bg-gray-800/60 border-gray-200 dark:border-gray-700 rounded-xl p-5 space-y-4"
            >
              <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100">
                Resume Analysis Result
              </h3>
              {analysisResult.projects?.length > 0 && (
                <div>
                  <p className="font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Projects:
                  </p>
                  <ul className="list-disc list-inside text-gray-600 dark:text-gray-400 space-y-1">
                    {analysisResult.projects.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                </div>
              )}
              {analysisResult.skills?.length > 0 && (
                <div>
                  <p className="font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Skills:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {analysisResult.skills.map((s, i) => (
                      <span key={i} className="bg-green-100 dark:bg-emerald-900/40 text-green-700 dark:text-emerald-300 px-3 py-1 rounded-full text-sm" >{s}</span>
                    ))}
                  </div>
                </div>
              )}

            </motion.div>
          )}
          <div className="mt-6">
            <div className="mb-3 flex items-center justify-between rounded-xl bg-gray-50 dark:bg-gray-800/60 px-4 py-2.5 text-xs text-gray-600 dark:text-gray-400 border border-gray-200 dark:border-gray-700">
              <span>Session cost: <strong>50 credits</strong></span>
              <span className={hasEnoughCredits ? "text-emerald-700 dark:text-emerald-400 font-medium" : "text-red-600 dark:text-red-400 font-medium"}>
                Available: {userData?.credits ?? 0} credits
              </span>
            </div>
            {!hasEnoughCredits && (
              <p className="mb-3 text-sm text-red-600 dark:text-red-400 text-center" role="alert">
                You need at least 50 credits to start a new interview.
              </p>
            )}
            {!showDetails && (
              <p className="mb-3 text-sm text-gray-500 dark:text-gray-400 text-center">
                Upload your resume to continue, or choose to fill the details manually.
              </p>
            )}
            {errors.submit && (
              <p className="mb-3 text-sm text-red-500 dark:text-red-400 text-center" role="alert">
                {errors.submit}
              </p>
            )}
            <motion.button
              onClick={handleStart}
              disabled={!showDetails || !role.trim() || !experience.trim() || (isManual && parseSkills(skillsInput).length === 0) || !hasEnoughCredits || loading}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              className="w-full px-6 py-3 rounded-xl bg-emerald-600 text-white font-semibold text-base shadow-lg shadow-emerald-600/25 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none transition flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
            >
              {loading ? (
                <>
                  <svg className="animate-spin h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  Processing...
                </>
              ) : (
                "Start Interview"
              )}
            </motion.button>
            <p className="mt-3 text-center text-xs text-gray-500 dark:text-gray-400">
              Your session is private and secured.
            </p>
          </div>
        </motion.div>
      </div>

      {isUploadOpen && (
        <div
          className="fixed inset-0 z-[999] flex items-center justify-center bg-black/40 backdrop-blur-sm px-4"
          onClick={closeUploadModal}
        >
          <motion.div
            ref={modalRef}
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="upload-resume-title"
            className="relative w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl shadow-2xl p-6"
          >
            <button
              type="button"
              onClick={closeUploadModal}
              ref={closeBtnRef}
              aria-label="Close upload modal"
              className="absolute top-2 right-2 text-gray-500 dark:text-gray-400 hover:text-black dark:hover:text-white transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-full h-11 w-11 flex items-center justify-center"
            >
              <FaTimes size={18} aria-hidden="true" />
            </button>

            <h3 id="upload-resume-title" className="text-lg font-bold tracking-tight text-gray-900 dark:text-gray-100">
              Upload Resume
            </h3>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Attach your resume to personalize the interview.
            </p>

            <motion.div
              whileHover={analysisStatus === "success" ? undefined : { scale: 1.01 }}
              animate={{ scale: isDragging ? 1.02 : 1 }}
              onClick={
                analysisStatus === "success" || analyzing
                  ? undefined
                  : () => document.getElementById("resumeUpload")?.click()
              }
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && analysisStatus !== "success" && !analyzing && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  document.getElementById("resumeUpload")?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (analysisStatus !== "success" && !analyzing) {
                  setIsDragging(true);
                }
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setIsDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (analysisStatus !== "success") {
                  const file = e.dataTransfer.files?.[0];
                  handleSelectFile(file);
                }
              }}
              role={analysisStatus === "success" ? undefined : "button"}
              tabIndex={analysisStatus === "success" ? undefined : 0}
              aria-label={
                analysisStatus === "success"
                  ? "Resume analyzed successfully"
                  : resumeFile
                  ? `Selected resume file: ${resumeFile.name}. Click or press Enter to change.`
                  : "Click, press Enter, or drag and drop to upload PDF resume"
              }
              aria-busy={analyzing}
              className={`group mt-5 min-h-[220px] flex flex-col items-center justify-center border-2 border-dashed rounded-2xl p-6 text-center transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                analysisStatus === "success"
                  ? "border-emerald-300 dark:border-emerald-700 bg-emerald-50/60 dark:bg-emerald-950/30"
                  : isDragging
                  ? "border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30 shadow-lg shadow-emerald-500/10"
                  : "border-gray-300 dark:border-gray-600 cursor-pointer hover:border-emerald-500 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/40"
              }`}
            >
              <input
                key={resumeFile ? resumeFile.name : "empty-file-input"}
                type="file"
                id="resumeUpload"
                accept="application/pdf,.pdf"
                className="hidden"
                disabled={analyzing}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  handleSelectFile(file);
                  e.target.value = "";
                }}
              />
              {analysisStatus === "success" ? (
                <>
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/40">
                    <FaCheckCircle className="text-2xl text-emerald-600 dark:text-emerald-400" />
                  </span>
                  <p className="mt-3 text-emerald-700 dark:text-emerald-400 font-medium">
                    Resume analyzed successfully
                  </p>
                </>
              ) : (
                <>
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/40 group-hover:bg-emerald-100 transition-colors">
                    <FaFileUpload className="text-2xl text-emerald-600 dark:text-emerald-400" />
                  </span>
                  <p className="mt-3 max-w-full break-all text-gray-700 dark:text-gray-300 font-medium">
                    {resumeFile
                      ? resumeFile.name
                      : "Click or drag & drop your resume (Optional)"}
                  </p>
                  <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400 tabular-nums">
                    {resumeFile ? `PDF · ${formatSize(resumeFile.size)}` : "PDF up to 5MB"}
                  </p>
                  {resumeFile && (
                    <div className="flex justify-center gap-3 mt-4">
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.02 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleUploadResume();
                        }}
                        disabled={analyzing}
                        className="min-h-[44px] min-w-[10.5rem] inline-flex items-center justify-center gap-2 bg-gray-900 text-white px-5 py-2.5 rounded-lg hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
                      >
                        {analyzing && (
                          <span aria-hidden="true" className="h-4 w-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                        )}
                        {analyzing ? "Analyzing..." : "Analyze Resume"}
                      </motion.button>
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.02 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setResumeFile(null);
                          setFileError("");
                          setAnalysisResult(null);
                          setAnalysisStatus(null);
                        }}
                        disabled={analyzing}
                        aria-label="Remove selected resume file"
                        className="min-h-[44px] bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 hover:border-red-500 text-red-500 dark:text-red-400 px-5 py-2.5 rounded-lg hover:bg-red-100 dark:hover:bg-red-950/50 disabled:opacity-50 disabled:cursor-not-allowed transition focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 cursor-pointer"
                      >
                        Remove
                      </motion.button>
                    </div>
                  )}
                </>
              )}
            </motion.div>

            {(fileError || analysisStatus === "error") && (
              <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 rounded-lg px-3 py-2">
                {fileError || analysisError}
              </p>
            )}

            <button
              type="button"
              onClick={closeUploadModal}
              className="mt-5 w-full min-h-11 px-6 py-3 rounded-xl bg-emerald-600 text-white font-semibold shadow-lg shadow-emerald-600/25 hover:bg-emerald-700 transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
            >
              Done
            </button>
          </motion.div>
        </div>
      )}
    </motion.div>
  );
}

export default Step1SetUp;
