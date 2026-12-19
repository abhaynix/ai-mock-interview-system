import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  FileUp,
  Plus,
  Save,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import api from "../api";
import { setUserData } from "../redux/userSlice";
import { PageHeader } from "@/components/shared/PageHeader";
import { ErrorState, LoadingState } from "@/components/shared/StateBlocks";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import PaymentHistoryCard from "@/components/PaymentHistoryCard";

const BuyCreditsModal = lazy(() => import("@/components/BuyCreditsModal"));

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_LIST_ITEMS = 15;
const MAX_TEXT_LENGTH = 100;

function normalizeList(items) {
  if (!Array.isArray(items)) return [];
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim().slice(0, MAX_TEXT_LENGTH);
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= MAX_LIST_ITEMS) break;
  }
  return out;
}

function computeLocalCompleteness(form) {
  let score = 0;
  if (form.targetRole.trim()) score += 20;
  if (form.experienceLevel.trim()) score += 20;
  if (form.skills.length > 0) score += 20;
  if (form.projects.length > 0) score += 15;
  if (form.education.trim()) score += 10;
  if (form.resumeSummary.trim()) score += 15;
  return Math.min(100, score);
}

export default function Profile() {
  const user = useSelector((state) => state.user.userData);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const [stats, setStats] = useState(null);
  const [loadingStats, setLoadingStats] = useState(true);
  const [statsError, setStatsError] = useState("");

  const [targetRole, setTargetRole] = useState(user?.profile?.targetRole || "");
  const [experienceLevel, setExperienceLevel] = useState(
    user?.profile?.experienceLevel || "",
  );
  const [skills, setSkills] = useState(() => normalizeList(user?.profile?.skills));
  const [skillDraft, setSkillDraft] = useState("");
  const [projectsText, setProjectsText] = useState(() =>
    normalizeList(user?.profile?.projects).join(", "),
  );
  const [education, setEducation] = useState(user?.profile?.education || "");
  const [resumeSummary, setResumeSummary] = useState(
    user?.profile?.resumeSummary || "",
  );

  const [uploadingResume, setUploadingResume] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [showBuyCredits, setShowBuyCredits] = useState(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  const syncFormFromProfile = (profile) => {
    if (!profile) return;
    setTargetRole(profile.targetRole || "");
    setExperienceLevel(profile.experienceLevel || "");
    setSkills(normalizeList(profile.skills));
    setProjectsText(normalizeList(profile.projects).join(", "));
    setEducation(profile.education || "");
    setResumeSummary(profile.resumeSummary || "");
  };

  useEffect(() => {
    let active = true;
    api
      .get("/api/interview/dashboard")
      .then(({ data }) => {
        if (active) setStats(data);
      })
      .catch(() => {
        if (active) setStatsError("Could not load interview statistics.");
      })
      .finally(() => {
        if (active) setLoadingStats(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const parsedProjects = normalizeList(projectsText.split(","));
  const completeness = computeLocalCompleteness({
    targetRole,
    experienceLevel,
    skills,
    projects: parsedProjects,
    education,
    resumeSummary,
  });

  // Shared by resume upload and profile save: same response shape, same state sync.
  const applyProfileResponse = (data) => {
    if (data?.profile) {
      syncFormFromProfile(data.profile);
    }
    if (data?.user) {
      dispatch(setUserData(data.user));
    } else if (user) {
      dispatch(
        setUserData({
          ...user,
          profile: data.profile,
          profileCompleteness: data.completeness,
        }),
      );
    }
    setSavedBanner(true);
  };

  const handleAddSkill = () => {
    const incoming = normalizeList(skillDraft.split(","));
    if (!incoming.length) return;
    const merged = normalizeList([...skills, ...incoming]);
    setSkills(merged);
    setSkillDraft("");
  };

  const handleRemoveSkill = (skillToRemove) => {
    setSkills((prev) => prev.filter((item) => item !== skillToRemove));
  };

  const handleResumeUpload = async (file) => {
    if (!file) return;
    const isPdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      toast.error("Please choose a PDF file (.pdf).");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      toast.error("This PDF exceeds 5 MB. Choose a smaller file.");
      return;
    }

    setUploadingResume(true);
    setSavedBanner(false);
    try {
      const formData = new FormData();
      formData.append("resume", file);
      const { data } = await api.post("/api/user/profile/resume", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      applyProfileResponse(data);
      toast.success("Resume extracted and saved to your profile.");
    } catch (err) {
      toast.error(
        err.response?.data?.message || "Failed to extract resume into your profile.",
      );
    } finally {
      setUploadingResume(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const payload = {
        targetRole: targetRole.trim().slice(0, MAX_TEXT_LENGTH),
        experienceLevel: experienceLevel.trim().slice(0, MAX_TEXT_LENGTH),
        skills: normalizeList(skills),
        projects: parsedProjects,
        education: education.trim().slice(0, 200),
        resumeSummary: resumeSummary.trim().slice(0, 1500),
      };

      const { data } = await api.put("/api/user/profile", payload);
      applyProfileResponse(data);
      toast.success("Profile changes saved.");
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not save profile changes.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleStartNextInterview = () => {
    sessionStorage.removeItem("activeInterviewId");
    navigate("/interview");
  };

  return (
    <div className="wrap wrap-narrow py-8 sm:py-10 space-y-6">
      <PageHeader
        kicker="Account"
        title="Profile"
        description="Save your resume details once so every future mock interview pre-fills automatically."
      />

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-5 pt-6">
          <div className="flex min-w-0 items-center gap-4">
            <Avatar className="size-16">
              <AvatarImage src={user?.picture || ""} alt={user?.name || "Profile picture"} />
              <AvatarFallback className="bg-foreground text-xl font-semibold text-background">
                {user?.name?.[0]?.toUpperCase() || "?"}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 space-y-1">
              <h2 className="font-montserrat text-xl font-semibold text-foreground truncate">
                {user?.name || "Candidate"}
              </h2>
              <p className="text-sm text-muted-foreground truncate">
                {user?.email || "Email unavailable"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                handleResumeUpload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingResume}
            >
              {uploadingResume ? (
                <Spinner className="size-4" />
              ) : (
                <FileUp className="size-4" aria-hidden="true" />
              )}
              {uploadingResume ? "Extracting resume…" : "Upload Resume (PDF)"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {savedBanner && (
        <Card className="border-primary/50 bg-accent/30">
          <CardContent className="flex flex-col gap-4 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  Your saved profile is ready
                </p>
                <p className="text-xs text-muted-foreground">
                  Jump straight into a personalized mock interview or continue exploring.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button type="button" size="sm" onClick={handleStartNextInterview}>
                Start Next Interview
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => navigate("/")}>
                Continue Exploring
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Saved Resume Profile & Completeness */}
      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="size-4 text-primary" aria-hidden="true" />
                Saved resume profile
              </CardTitle>
              <CardDescription className="mt-1">
                {user?.profile?.resumeUpdatedAt
                  ? `Last updated ${new Date(user.profile.resumeUpdatedAt).toLocaleDateString()}`
                  : "Upload a PDF resume above or fill in your details manually."}
              </CardDescription>
            </div>
            <Badge variant="outline" className="font-mono tabular-nums">
              {completeness}% complete
            </Badge>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Profile completeness</span>
              <span className="font-mono tabular-nums">{completeness}%</span>
            </div>
            <Progress value={completeness} className="h-2" />
          </div>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSaveProfile} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="profile-target-role">Target role</Label>
                <Input
                  id="profile-target-role"
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  maxLength={MAX_TEXT_LENGTH}
                  placeholder="e.g. Frontend Engineer"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="profile-experience">Experience level</Label>
                <Input
                  id="profile-experience"
                  value={experienceLevel}
                  onChange={(e) => setExperienceLevel(e.target.value)}
                  maxLength={MAX_TEXT_LENGTH}
                  placeholder="e.g. 3 years"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-skills-input">Skills</Label>
              <div className="flex gap-2">
                <Input
                  id="profile-skills-input"
                  value={skillDraft}
                  onChange={(e) => setSkillDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddSkill();
                    }
                  }}
                  placeholder="Add skills (comma-separated or press Enter)"
                />
                <Button type="button" variant="outline" size="sm" onClick={handleAddSkill}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  Add
                </Button>
              </div>
              {skills.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {skills.map((skill) => (
                    <Badge key={skill} variant="secondary" className="gap-1.5 pr-1.5">
                      <span>{skill}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveSkill(skill)}
                        aria-label={`Remove skill ${skill}`}
                        className="rounded-xs p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <X className="size-3" aria-hidden="true" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-projects">Key projects (comma-separated)</Label>
              <Input
                id="profile-projects"
                value={projectsText}
                onChange={(e) => setProjectsText(e.target.value)}
                placeholder="e.g. Analytics Dashboard, Realtime Chat App"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-education">Education</Label>
              <Input
                id="profile-education"
                value={education}
                onChange={(e) => setEducation(e.target.value)}
                maxLength={200}
                placeholder="e.g. B.Tech in Computer Science"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-summary">Resume summary</Label>
              <Textarea
                id="profile-summary"
                value={resumeSummary}
                onChange={(e) => setResumeSummary(e.target.value)}
                maxLength={1500}
                rows={4}
                placeholder="Brief summary of your background and focus areas…"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="text-xs text-muted-foreground">
                Uploading a resume is free and does not use interview credits.
              </p>
              <Button type="submit" disabled={savingProfile}>
                {savingProfile ? (
                  <Spinner className="size-4" />
                ) : (
                  <Save className="size-4" aria-hidden="true" />
                )}
                {savingProfile ? "Saving…" : "Save Changes"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Account details</CardTitle>
          <Button type="button" size="sm" onClick={() => setShowBuyCredits(true)}>
            <CreditCard className="size-3.5" aria-hidden="true" />
            Buy Credits
          </Button>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-5 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                Available credits
              </dt>
              <dd className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-foreground">
                {user?.credits ?? stats?.credits ?? 0}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                Account role
              </dt>
              <dd className="mt-1.5 text-sm font-medium capitalize text-foreground">
                {user?.role || "user"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                Member since
              </dt>
              <dd className="mt-1.5 font-mono text-sm text-foreground">
                {user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : "Unavailable"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                Last sign in
              </dt>
              <dd className="mt-1.5 font-mono text-sm text-foreground">
                {user?.lastLoginAt
                  ? new Date(user.lastLoginAt).toLocaleDateString()
                  : "Unavailable"}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <PaymentHistoryCard
        onBuyCredits={() => setShowBuyCredits(true)}
        refreshKey={historyRefreshKey}
      />

      <Card>
        <CardHeader>
          <CardTitle>Interview statistics</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {loadingStats ? (
            <LoadingState label="Loading statistics…" className="border-0 py-6" />
          ) : statsError ? (
            <ErrorState message={statsError} />
          ) : stats ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <p className="text-xs font-semibold text-muted-foreground">
                  Total started
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {stats.totalInterviews}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted-foreground">
                  Completed
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {stats.completedInterviews}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted-foreground">
                  Average score
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {stats.completedInterviews ? `${stats.averageScore}/10` : "No scores yet"}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Statistics unavailable.</p>
          )}

          <Separator />

          <div className="flex flex-wrap gap-6 text-xs font-semibold">
            <Link to="/history" className="text-link hover:underline">
              View interview history
            </Link>
            <Link to="/dashboard" className="text-link hover:underline">
              Go to dashboard
            </Link>
          </div>
        </CardContent>
      </Card>

      {showBuyCredits && (
        <Suspense fallback={null}>
          <BuyCreditsModal
            onClose={() => setShowBuyCredits(false)}
            onPaymentSuccess={() => setHistoryRefreshKey((k) => k + 1)}
          />
        </Suspense>
      )}
    </div>
  );
}
