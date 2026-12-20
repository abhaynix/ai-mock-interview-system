import React, { lazy, Suspense, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  Briefcase,
  CheckCircle2,
  Cpu,
  CreditCard,
  FileUp,
  Layers,
  Mic,
  PenLine,
  Trash2,
  UserCheck,
} from "lucide-react";
import api from "../api";
import { useSelector, useDispatch } from "react-redux";
import { setUserData } from "../redux/userSlice";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Chip } from "@/components/ui/chip";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const BuyCreditsModal = lazy(() => import("@/components/BuyCreditsModal"));

// Must match the contract enforced by POST /api/interview/generate-question.
const MAX_LIST_ITEMS = 15;
const MAX_TEXT_LENGTH = 100;

const toCleanList = (value) =>
  (Array.isArray(value) ? value : [])
    .filter((item) => typeof item === "string")
    .map((item) => item.trim().slice(0, MAX_TEXT_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_LIST_ITEMS);

const MODES = [
  { id: "Technical", label: "Technical", hint: "Coding & fundamentals", icon: Cpu },
  { id: "Behavioral", label: "Behavioral", hint: "STAR & leadership", icon: UserCheck },
  { id: "System Design", label: "System Design", hint: "Architecture & scale", icon: Layers },
];

function Step1SetUp({ onStart }) {
  const [loading, setLoading] = useState(false);
  const { userData } = useSelector((state) => state.user);
  const dispatch = useDispatch();
  const savedProfile = userData?.profile;
  const hasSavedProfile = Boolean(
    savedProfile?.targetRole?.trim() || savedProfile?.experienceLevel?.trim(),
  );
  const requestIdRef = React.useRef(null);
  const [role, setRole] = useState(() => savedProfile?.targetRole || "");
  const [experience, setExperience] = useState(() => savedProfile?.experienceLevel || "");
  const [mode, setMode] = useState("Technical");
  const [errors, setErrors] = useState({});
  // Resume first: manual entry is the opt-out path
  const [isManual, setIsManual] = useState(false);
  const [customizingSession, setCustomizingSession] = useState(false);
  const [saveToProfile, setSaveToProfile] = useState(true);
  const [skillsInput, setSkillsInput] = useState(() =>
    toCleanList(savedProfile?.skills).join(", "),
  );

  const [resumeFile, setResumeFile] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisStatus, setAnalysisStatus] = useState(null); // null | "success" | "error"
  const [analysisError, setAnalysisError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [showBuyCredits, setShowBuyCredits] = useState(false);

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
      document.getElementById(`mode-option-${nextMode.id}`)?.focus();
    }, 0);
  };

  const closeUploadModal = () => {
    setIsUploadOpen(false);
    setAnalysisStatus(null);
    setAnalysisError("");
  };

  const MAX_FILE_SIZE = 5 * 1024 * 1024;
  const parseSkills = (value) =>
    toCleanList(value.split(",")).filter((v, i, a) => a.indexOf(v) === i);
  const resumeActive = !isManual && Boolean(analysisResult);
  const usingSavedProfile = !isManual && !resumeActive && hasSavedProfile;
  const handleManualToggle = () => {
    const enteringManual = !isManual;
    setIsManual(enteringManual);
    setErrors({});
    requestIdRef.current = null;
    if (!enteringManual) return;
    // Wait for the manual fields to render, then bring the first one into view.
    requestAnimationFrame(() => {
      const input = document.getElementById("target-role");
      if (!input) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      input.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      input.focus({ preventScroll: true });
    });
  };

  const showDetails = isManual || resumeActive || usingSavedProfile;
  const hasEnoughCredits = (userData?.credits ?? 0) >= 50;

  const formatSize = (bytes) =>
    bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  const handleSelectFile = (file) => {
    if (!file) return;
    const isPdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      setAnalysisStatus("error");
      setAnalysisError("Please choose a PDF file (.pdf).");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setAnalysisStatus("error");
      setAnalysisError("This PDF is over 5 MB. Choose a smaller file (up to 5 MB).");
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
    } else if (
      skillsInput
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean).length > MAX_LIST_ITEMS
    ) {
      newErrors.skills = `Add up to ${MAX_LIST_ITEMS} skills or topics`;
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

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
      const nextSkills = toCleanList(response.data?.skills);
      setSkillsInput(nextSkills.join(", "));
      if (saveToProfile) {
        api
          .put("/api/user/profile", {
            targetRole: (r && String(r).trim()) || role.trim(),
            experienceLevel: (e && String(e).trim()) || experience.trim(),
            skills: nextSkills,
            projects: toCleanList(response.data?.projects),
            resumeSummary: (response.data?.resumeText || "").slice(0, 500),
          })
          .then(({ data: profileRes }) => {
            if (profileRes?.user) {
              dispatch(setUserData(profileRes.user));
            }
          })
          .catch(() => {});
      }
      requestIdRef.current = null;
      setAnalysisStatus("success");
      setTimeout(() => {
        setIsUploadOpen(false);
      }, 1100);
    } catch (error) {
      console.error("Resume analysis failed:", error);
      setAnalysisStatus("error");
      setAnalysisError(
        error.response?.data?.message ||
          "Could not read this resume. Check that it is a text-based PDF (not a scanned image) and try again.",
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleStart = async () => {
    if (!validate()) return;
    if (!hasEnoughCredits) {
      setErrors({
        submit: "Not enough credits. At least 50 credits are required to start an interview.",
      });
      return;
    }
    setLoading(true);
    setErrors({});
    try {
      const resumeText = resumeActive
        ? analysisResult?.resumeText || ""
        : usingSavedProfile
          ? savedProfile?.resumeSummary || ""
          : "";
      const resumeId = resumeActive ? analysisResult?.resumeId || undefined : undefined;
      const skills = parseSkills(skillsInput);
      const projects = resumeActive
        ? toCleanList(analysisResult?.projects)
        : usingSavedProfile
          ? toCleanList(savedProfile?.projects)
          : [];
      requestIdRef.current ||= crypto.randomUUID();
      const result = await api.post("/api/interview/generate-question", {
        role,
        experience,
        mode,
        resumeText,
        resumeId,
        skills,
        projects,
        useSavedProfile: usingSavedProfile,
        requestId: requestIdRef.current,
      });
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

  const canStart =
    showDetails &&
    Boolean(role.trim()) &&
    Boolean(experience.trim()) &&
    (!isManual || parseSkills(skillsInput).length > 0) &&
    hasEnoughCredits &&
    !loading;

  return (
    <div className="wrap py-8 sm:py-10">
      <div className="grid gap-6 lg:grid-cols-[1fr_320px] lg:items-start">
        {/* Main configuration form */}
        <Card>
          <CardHeader className="border-b border-border">
            <p className="text-xs font-medium text-primary">
              Session setup
            </p>
            <CardTitle className="font-heading text-2xl font-semibold tracking-[-0.02em]">
              Configure your interview
            </CardTitle>
            <CardDescription>
              Upload a PDF resume to auto-fill your profile, or enter your target role and topics
              manually.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6 pt-6">
            {usingSavedProfile && (
              <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-primary/25 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
                    <span className="text-[13px] font-semibold text-foreground">
                      Using saved profile
                    </span>
                    {savedProfile?.resumeUpdatedAt && (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        • Last updated {new Date(savedProfile.resumeUpdatedAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Your role, experience, skills, and projects are pre-filled for a 1-click start.
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCustomizingSession((v) => !v)}
                  >
                    {customizingSession ? "Done customizing" : "Customize for this interview"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsUploadOpen(true)}
                  >
                    Upload New Resume
                  </Button>
                </div>
              </div>
            )}

            {/* Resume upload or manual switch */}
            {!isManual && !usingSavedProfile && (
              <div className="space-y-2">
                <Label htmlFor="resume-upload-trigger">Resume (PDF)</Label>
                <div className="flex gap-2">
                  <button
                    id="resume-upload-trigger"
                    type="button"
                    onClick={() => setIsUploadOpen(true)}
                    className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-[var(--radius-sm)] border border-border bg-[var(--surface-grouped)] px-4 py-2.5 text-left transition-all hover:border-foreground/30 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <FileUp className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    <span
                      className={`truncate text-sm ${
                        resumeFile ? "font-medium text-foreground" : "text-muted-foreground"
                      }`}
                    >
                      {resumeFile
                        ? `${resumeFile.name} · ${formatSize(resumeFile.size)}`
                        : "Upload your resume (PDF) to auto-fill details"}
                    </span>
                  </button>
                  {resumeFile && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-lg"
                      onClick={() => {
                        setResumeFile(null);
                        setAnalysisResult(null);
                        setAnalysisStatus(null);
                      }}
                      aria-label="Remove selected resume"
                    >
                      <Trash2 className="size-4 text-destructive" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-3">
              {!isManual && (
                <div className="flex items-center gap-3" role="separator" aria-label="or">
                  <span className="h-px flex-1 bg-border" aria-hidden="true" />
                  <span className="text-xs font-medium tracking-wider text-muted-foreground" aria-hidden="true">
                    OR
                  </span>
                  <span className="h-px flex-1 bg-border" aria-hidden="true" />
                </div>
              )}
              <button
                type="button"
                onClick={handleManualToggle}
                aria-expanded={isManual}
                className="manual-switch group flex min-h-[44px] w-full items-center gap-3 rounded-[var(--radius-sm)] border border-border bg-transparent px-4 py-2 text-left transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.2,0,0,1)] hover:border-foreground/30 hover:bg-muted active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none motion-reduce:active:scale-100"
              >
                {isManual ? (
                  <FileUp className="size-4 shrink-0 text-primary" aria-hidden="true" />
                ) : (
                  <PenLine className="size-4 shrink-0 text-primary" aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-foreground">
                    {isManual ? "Upload a resume instead" : "Continue without resume"}
                  </span>
                  {!isManual && (
                    <span className="block text-xs text-muted-foreground">Fill details manually</span>
                  )}
                </span>
                {!isManual && (
                  <ArrowDown
                    className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-[cubic-bezier(0.2,0,0,1)] group-hover:translate-y-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0"
                    aria-hidden="true"
                  />
                )}
              </button>
            </div>

            {showDetails && (
              <div className="space-y-5 border-t border-border pt-6">
                <div className="space-y-1.5">
                  <Label htmlFor="target-role">
                    Target role <span className="text-destructive">*</span>
                  </Label>
                  <div className="relative">
                    <Briefcase
                      className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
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
                      aria-invalid={Boolean(errors.role)}
                      className="pl-10"
                    />
                  </div>
                  {errors.role && (
                    <p className="text-xs text-destructive" role="alert">
                      {errors.role}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="experience-level">
                    Experience level <span className="text-destructive">*</span>
                  </Label>
                  <Input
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
                    aria-invalid={Boolean(errors.experience)}
                  />
                  {errors.experience && (
                    <p className="text-xs text-destructive" role="alert">
                      {errors.experience}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="skills-topics">
                    Skills / topics{" "}
                    {isManual ? (
                      <span className="text-destructive">*</span>
                    ) : (
                      <span className="font-normal normal-case tracking-normal text-muted-foreground">
                        (optional)
                      </span>
                    )}
                  </Label>
                  <Input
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
                  />
                  {errors.skills && (
                    <p className="text-xs text-destructive" role="alert">
                      {errors.skills}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Interview mode */}
            <div className="space-y-2 border-t border-border pt-6">
              <Label id="interview-mode-label">
                Interview mode <span className="text-destructive">*</span>
              </Label>
              <div
                className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                role="radiogroup"
                aria-labelledby="interview-mode-label"
                onKeyDown={handleModeKeyDown}
              >
                {MODES.map((m) => {
                  const selected = mode === m.id;
                  return (
                    <button
                      key={m.id}
                      id={`mode-option-${m.id}`}
                      type="button"
                      onClick={() => {
                        setMode(m.id);
                        requestIdRef.current = null;
                      }}
                      role="radio"
                      aria-checked={selected}
                      tabIndex={selected ? 0 : -1}
                      className={`flex flex-col items-start gap-1.5 p-4 text-left ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        selected
                          ? "bg-accent/50 text-foreground ring-primary"
                          : "bg-background text-muted-foreground ring-border hover:text-foreground hover:ring-foreground/30"
                      }`}
                    >
                      <m.icon
                        className={`size-4 ${selected ? "text-primary" : "text-muted-foreground"}`}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-semibold text-foreground">
                        {m.label}
                      </span>
                      <span className="text-xs text-muted-foreground">{m.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {analysisStatus === "success" && analysisResult && (
              <div className="border border-border bg-muted/40 p-4 space-y-3">
                <p className="text-xs font-semibold text-foreground">
                  Extracted from resume
                </p>
                {analysisResult.projects?.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-muted-foreground mb-1">Projects</p>
                    <ul className="list-disc list-inside text-xs text-foreground space-y-1">
                      {analysisResult.projects.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {analysisResult.skills?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {analysisResult.skills.map((s, i) => (
                      <Chip key={i}>{s}</Chip>
                    ))}
                  </div>
                )}
              </div>
            )}

            {!hasEnoughCredits && (
              <Alert variant="destructive" role="alert">
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <span>
                    You have{" "}
                    <strong className="font-semibold tabular-nums">
                      {userData?.credits ?? 0} credits
                    </strong>{" "}
                    and need at least 50 credits to start a mock interview.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowBuyCredits(true)}
                    className="shrink-0 bg-background text-foreground hover:bg-muted"
                  >
                    <CreditCard className="size-3.5" aria-hidden="true" />
                    Buy Credits (from ₹19)
                  </Button>
                </AlertDescription>
              </Alert>
            )}

            {errors.submit && (
              <Alert variant="destructive" role="alert">
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertDescription>{errors.submit}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-3 pt-2">
              {!showDetails && (
                <p className="text-xs text-muted-foreground">
                  Upload your resume to continue, or choose to fill the details manually.
                </p>
              )}
              <Button
                type="button"
                size="lg"
                onClick={handleStart}
                disabled={!canStart}
                className="w-full"
              >
                {loading ? (
                  <>
                    <Spinner className="size-4" />
                    Generating questions…
                  </>
                ) : (
                  "Start interview"
                )}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Session summary sidebar */}
        <aside className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Session overview</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <span className="text-muted-foreground">Session cost</span>
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  50 credits
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-border pb-3">
                <span className="text-muted-foreground">Available balance</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    hasEnoughCredits ? "text-primary" : "text-destructive"
                  }`}
                >
                  {userData?.credits ?? 0} credits
                </span>
              </div>
              <div className="space-y-2.5 pt-1 text-xs text-muted-foreground">
                <div className="flex items-start gap-2.5">
                  <Mic className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>Answer aloud using your microphone or type directly in the editor.</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>Each question is evaluated immediately with strengths and tips.</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>

      {/* Resume upload dialog */}
      <Dialog
        open={isUploadOpen}
        onOpenChange={(open) => {
          if (!open) closeUploadModal();
        }}
      >
        <DialogContent className="sm:max-w-md p-6">
          <DialogHeader>
            <DialogTitle>Upload resume</DialogTitle>
            <DialogDescription>
              Attach a text-based PDF resume (up to 5 MB) to personalize your questions.
            </DialogDescription>
          </DialogHeader>

          <div
            onClick={
              analysisStatus === "success" || analyzing
                ? undefined
                : () => document.getElementById("resumeUpload")?.click()
            }
            onKeyDown={(e) => {
              if (
                e.target === e.currentTarget &&
                analysisStatus !== "success" &&
                !analyzing &&
                (e.key === "Enter" || e.key === " ")
              ) {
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
                handleSelectFile(e.dataTransfer.files?.[0]);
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
            className={`flex min-h-48 flex-col items-center justify-center border border-dashed p-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              analysisStatus === "success"
                ? "border-primary bg-accent/40"
                : isDragging
                  ? "border-primary bg-accent/30"
                  : "border-border hover:border-foreground/40 hover:bg-muted/40 cursor-pointer"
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
                handleSelectFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />

            {analysisStatus === "success" ? (
              <div className="space-y-2">
                <CheckCircle2 className="mx-auto size-8 text-primary" aria-hidden="true" />
                <p className="text-sm font-medium text-foreground">
                  Resume analyzed successfully
                </p>
              </div>
            ) : (
              <>
                <FileUp className="size-7 text-primary" aria-hidden="true" />
                <p className="mt-3 max-w-full break-all text-sm font-medium text-foreground">
                  {resumeFile
                    ? resumeFile.name
                    : "Drop your PDF resume here, or click to browse"}
                </p>
                <p className="mt-1 font-mono text-xs text-muted-foreground tabular-nums">
                  {resumeFile ? `PDF · ${formatSize(resumeFile.size)}` : "PDF up to 5 MB"}
                </p>

                {resumeFile && (
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleUploadResume();
                      }}
                      disabled={analyzing}
                    >
                      {analyzing && <Spinner className="size-3.5" />}
                      {analyzing ? "Analyzing…" : "Analyze resume"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        setResumeFile(null);
                        setAnalysisResult(null);
                        setAnalysisStatus(null);
                      }}
                      disabled={analyzing}
                    >
                      Remove
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>

          {analysisStatus === "error" && analysisError && (
            <Alert variant="destructive" role="alert">
              <AlertCircle className="size-4" aria-hidden="true" />
              <AlertDescription>{analysisError}</AlertDescription>
            </Alert>
          )}

          <label className="flex items-center gap-2.5 text-xs text-muted-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={saveToProfile}
              onChange={(e) => setSaveToProfile(e.target.checked)}
              className="size-4 accent-primary cursor-pointer"
            />
            <span>Save to my profile for future interviews</span>
          </label>

          <Button type="button" variant="outline" onClick={closeUploadModal} className="w-full">
            {analysisStatus === "success" ? "Done" : "Close"}
          </Button>
        </DialogContent>
      </Dialog>

      {showBuyCredits && (
        <Suspense fallback={null}>
          <BuyCreditsModal onClose={() => setShowBuyCredits(false)} />
        </Suspense>
      )}
    </div>
  );
}

export default Step1SetUp;
