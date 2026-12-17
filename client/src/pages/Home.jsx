import { useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import AuthModel from "../components/AuthModel";
import { appConfig } from "../config";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";

const DISMISS_PROFILE_PROMPT_KEY = "dismissProfilePrompt";

const WORKFLOW_ITEMS = [
  {
    title: "Upload your PDF resume once",
    description:
      "We extract your target role, years of experience, skills, and projects into your saved profile without deducting credits, so future sessions pre-fill in one click.",
  },
  {
    title: "Answer 5 timed questions by voice or text",
    description:
      "Each session generates 5 questions (easy to hard) scoped to your stack, with a live countdown timer and browser speech-to-text.",
  },
  {
    title: "Inspect per-question scores and export PDF",
    description:
      "Every response is graded on accuracy, relevance, completeness, communication, and confidence, paired with a suggested answer you can download as a PDF.",
  },
];

const CAPABILITIES = [
  {
    title: "Five-metric answer grading",
    description:
      "Scores each response from 0 to 10 across technical accuracy, relevance, completeness, communication quality, and confidence—never a single vague number.",
  },
  {
    title: "No repeat questions across sessions",
    description:
      "When you reuse your saved resume profile, PrepVisor checks your last 15 asked questions and steers new prompts away from topics you already answered.",
  },
  {
    title: "Resume-grounded follow-ups",
    description:
      "At least two questions per session reference the specific projects and skills parsed from your PDF instead of generic textbook trivia.",
  },
  {
    title: "Complete history & PDF archive",
    description:
      "Resume incomplete sessions from where you left off, compare average scores over time, or export any report to PDF.",
  },
];

const MODES = [
  {
    mode: "Technical",
    title: "Technical round",
    description:
      "Language fundamentals, debugging scenarios, and implementation trade-offs tailored to your listed stack.",
  },
  {
    mode: "Behavioral",
    title: "Behavioral (HR)",
    description:
      "STAR-format prompts probing ownership, conflict resolution, and decisions from your past projects.",
  },
  {
    mode: "System Design",
    title: "System design",
    description:
      "Scalability, caching, data modeling, and architecture trade-offs calibrated to your experience level.",
  },
];

const SAMPLE_RUBRIC = [
  { label: "Technical accuracy", score: 9 },
  { label: "Relevance", score: 9 },
  { label: "Completeness", score: 8 },
  { label: "Communication", score: 8 },
  { label: "Confidence", score: 8 },
];

function Home() {
  const { userData } = useSelector((state) => state.user);
  const [showAuth, setShowAuth] = useState(false);
  const [profilePromptDismissed, setProfilePromptDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_PROFILE_PROMPT_KEY) === "1";
    } catch {
      return false;
    }
  });
  const navigate = useNavigate();

  const showProfilePrompt =
    Boolean(userData) &&
    (userData?.profileCompleteness ?? 0) < 100 &&
    !profilePromptDismissed;

  const handleDismissProfilePrompt = () => {
    setProfilePromptDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_PROFILE_PROMPT_KEY, "1");
    } catch {
      // sessionStorage unavailable
    }
  };

  const handlePrimaryAction = () => {
    if (!userData) {
      setShowAuth(true);
      return;
    }
    sessionStorage.removeItem("activeInterviewId");
    navigate("/interview");
  };

  const handleSecondaryAction = () => {
    if (!userData) {
      setShowAuth(true);
      return;
    }
    navigate("/dashboard");
  };

  return (
    <div className="flex-1 bg-background">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 md:py-16 space-y-20">
        {showProfilePrompt && (
          <Card className="border-primary/40 bg-card">
            <CardContent className="flex flex-col gap-4 pt-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="tabular-nums">
                    {userData?.profileCompleteness ?? 0}% complete
                  </Badge>
                  <span className="text-xs font-medium text-primary">
                    Saved profile
                  </span>
                </div>
                <p className="text-base font-semibold text-foreground">
                  Complete your profile in 10s by uploading your resume
                </p>
                <p className="text-sm text-muted-foreground">
                  Save your role, skills, and projects once so future mock interviews auto-fill in 1 click.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                <Button type="button" size="sm" onClick={() => navigate("/profile")}>
                  Complete Profile
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleDismissProfilePrompt}
                >
                  Do this later
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Hero: concrete positioning + live product preview */}
        <section className="grid gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
          <div className="space-y-6">
            <h1 className="font-heading text-balance text-3xl font-semibold tracking-[-0.028em] text-foreground sm:text-5xl sm:leading-[1.08]">
              Rehearse 5 resume-grounded interview questions before your real panel.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              {appConfig.brandName} reads your PDF resume, runs a timed Technical, Behavioral, or
              System Design round by voice or text, and grades every answer on a 5-point rubric.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button type="button" size="lg" onClick={handlePrimaryAction}>
                {userData ? "Start 5-question interview" : "Start a mock interview"}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
              <Button type="button" variant="outline" size="lg" onClick={handleSecondaryAction}>
                {userData ? "Open dashboard" : "Sign in with Google"}
              </Button>
            </div>

            <p className="text-xs text-muted-foreground tabular-nums">
              100 free credits on signup · 50 credits per 5-question session · Exportable PDF reports
            </p>
          </div>

          {/* Product Preview: actual session & rubric structure */}
          <Card aria-label="Sample interview session and scoring rubric" className="rounded-[var(--radius-lg)] border-border bg-[var(--surface-elevated)] shadow-[var(--shadow-md)]">
            <CardHeader className="space-y-3 border-b border-border pb-4">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Frontend Engineer · Technical</span>
                <span className="tabular-nums">Question 2 of 5 · 1:30</span>
              </div>
              <p className="text-sm font-medium leading-snug text-foreground">
                &ldquo;How do you diagnose and prevent unnecessary re-renders in a large React
                application?&rdquo;
              </p>
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Session evaluation preview
                </span>
                <span className="text-lg font-semibold tabular-nums text-primary">
                  8.4 / 10
                </span>
              </div>
              <div className="space-y-2.5">
                {SAMPLE_RUBRIC.map((metric) => (
                  <div key={metric.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">{metric.label}</span>
                      <span className="font-medium tabular-nums text-foreground">
                        {metric.score}/10
                      </span>
                    </div>
                    <Progress value={metric.score * 10} className="h-1.5" />
                  </div>
                ))}
              </div>
              <p className="border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
                Includes strengths, gaps, and a model answer for every question, saved to your
                history and downloadable as a PDF.
              </p>
            </CardContent>
          </Card>
        </section>

        <Separator />

        {/* Workflow */}
        <section aria-labelledby="workflow-heading" className="space-y-6">
          <h2
            id="workflow-heading"
            className="font-heading text-balance text-2xl font-semibold tracking-[-0.018em] text-foreground sm:text-3xl"
          >
            From PDF resume to graded report in three steps
          </h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {WORKFLOW_ITEMS.map((item) => (
              <Card key={item.title} className="bg-card">
                <CardHeader>
                  <CardTitle>{item.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Capabilities */}
        <section aria-labelledby="capabilities-heading" className="space-y-6">
          <h2
            id="capabilities-heading"
            className="font-heading text-balance text-2xl font-semibold tracking-[-0.018em] text-foreground sm:text-3xl"
          >
            What each session checks
          </h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {CAPABILITIES.map((cap) => (
              <Card key={cap.title} className="bg-card">
                <CardHeader>
                  <CardTitle>{cap.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {cap.description}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Modes */}
        <section aria-labelledby="modes-heading" className="space-y-6">
          <h2
            id="modes-heading"
            className="font-heading text-balance text-2xl font-semibold tracking-[-0.018em] text-foreground sm:text-3xl"
          >
            Choose the round you are preparing for
          </h2>

          <div className="divide-y divide-border overflow-hidden rounded-[var(--radius-md)] border border-border bg-[var(--surface-elevated)] shadow-[var(--shadow-sm)]">
            {MODES.map((item) => (
              <div
                key={item.mode}
                className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-sm font-semibold text-foreground">
                      {item.title}
                    </h3>
                    <Badge variant="outline">{item.mode}</Badge>
                  </div>
                  <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handlePrimaryAction}
                  className="shrink-0 self-start sm:self-center"
                >
                  Start {item.mode}
                </Button>
              </div>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="rounded-[var(--radius-lg)] border border-border bg-[var(--surface-elevated)] p-6 shadow-[var(--shadow-sm)] sm:p-10">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <h2 className="text-balance text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                Your first two mock interviews are on us
              </h2>
              <p className="max-w-xl text-sm text-muted-foreground">
                Sign in to receive 100 free credits (enough for two full 5-question rounds), plus
                +200 credits whenever a friend joins through your referral link.
              </p>
            </div>
            <Button
              type="button"
              size="lg"
              onClick={handlePrimaryAction}
              className="shrink-0 self-start sm:self-center"
            >
              {userData ? "Start new session" : "Claim 100 free credits"}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </section>
      </div>

      {showAuth && <AuthModel onClose={() => setShowAuth(false)} />}
    </div>
  );
}

export default Home;
