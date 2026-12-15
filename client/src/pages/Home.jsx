import { useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FileText,
  Layers,
  Mic,
  SlidersHorizontal,
  Terminal,
  Upload,
} from "lucide-react";
import AuthModel from "../components/AuthModel";
import { appConfig } from "../config";
import { GrainBackground } from "@/components/backdrop";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Highlight } from "@/components/ui/highlight";
import { Separator } from "@/components/ui/separator";

const STEPS = [
  {
    number: "01",
    icon: SlidersHorizontal,
    title: "Configure your session",
    description:
      "Upload a PDF resume to auto-fill role, experience, and skills, or enter your target role and topics manually.",
  },
  {
    number: "02",
    icon: Mic,
    title: "Answer with voice or text",
    description:
      "Respond to tailored questions under a per-question countdown with live speech-to-text or keyboard input.",
  },
  {
    number: "03",
    icon: BarChart3,
    title: "Review your report",
    description:
      "Inspect per-question scores, strengths, areas to improve, and export a formatted PDF report.",
  },
];

const CAPABILITIES = [
  {
    icon: CheckCircle2,
    tag: "Evaluation",
    title: "Structured AI scoring",
    description:
      "Every answer is scored across technical accuracy, relevance, completeness, and communication.",
  },
  {
    icon: Upload,
    tag: "Resume",
    title: "PDF resume extraction",
    description:
      "Parse your target role, experience level, skills, and projects from a PDF resume to ground questions in your background.",
  },
  {
    icon: FileText,
    tag: "Reports",
    title: "One-click PDF export",
    description:
      "Download individual session reports or export your entire completed interview history to PDF.",
  },
  {
    icon: Layers,
    tag: "Analytics",
    title: "Session history & trends",
    description:
      "Track completed interviews, average scores, and resume incomplete sessions anytime from your dashboard.",
  },
];

const MODES = [
  {
    mode: "Technical",
    title: "Technical interview",
    description:
      "Role-specific questions covering core fundamentals, problem-solving, debugging, and practical implementation.",
  },
  {
    mode: "Behavioral",
    title: "Behavioral (HR)",
    description:
      "Situational and collaboration prompts that evaluate ownership, communication clarity, and past project decisions.",
  },
  {
    mode: "System Design",
    title: "System design",
    description:
      "Architecture, scalability, and trade-off discussions scoped to your experience level.",
  },
];

const DISMISS_PROFILE_PROMPT_KEY = "dismissProfilePrompt";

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
    <div className="relative flex-1 overflow-x-hidden">
      <GrainBackground fixed dim />

      <div className="relative z-10 mx-auto max-w-6xl px-4 py-14 sm:px-6 md:py-20 space-y-20">
        {showProfilePrompt && (
          <Card className="border-primary/40 bg-card/95">
            <CardContent className="flex flex-col gap-4 pt-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="font-mono tabular-nums">
                    {userData?.profileCompleteness ?? 0}% complete
                  </Badge>
                  <span className="font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-primary uppercase">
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

        {/* Hero */}
        <section className="max-w-3xl space-y-6">
          <Badge variant="outline" className="font-mono">
            AI-powered mock interviews
          </Badge>

          <h1 className="font-montserrat text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.12]">
            Practice interviews with{" "}
            <Highlight>structured AI feedback</Highlight>
          </h1>

          <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            {appConfig.brandName} generates role-specific questions from your resume or target
            role, captures voice or typed answers under real timing, and scores every response.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button type="button" size="lg" onClick={handlePrimaryAction}>
              Start interview
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
            <Button type="button" variant="outline" size="lg" onClick={handleSecondaryAction}>
              {userData ? "Open dashboard" : "Sign in"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs text-muted-foreground">
            <span className="font-mono">50 credits per session</span>
            <span aria-hidden="true">·</span>
            <span>Voice &amp; text answers</span>
            <span aria-hidden="true">·</span>
            <span>PDF report export</span>
          </div>
        </section>

        <Separator />

        {/* Workflow */}
        <section aria-labelledby="workflow-heading" className="space-y-6">
          <div className="space-y-2">
            <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.16em] text-primary uppercase">
              How it works
            </p>
            <h2
              id="workflow-heading"
              className="font-montserrat text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
            >
              Three steps from setup to report
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {STEPS.map((item) => (
              <Card key={item.number} className="bg-card/90">
                <CardHeader className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold tracking-widest text-primary">
                      STEP {item.number}
                    </span>
                    <item.icon className="size-4 text-muted-foreground" aria-hidden="true" />
                  </div>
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
          <div className="space-y-2">
            <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.16em] text-primary uppercase">
              Capabilities
            </p>
            <h2
              id="capabilities-heading"
              className="font-montserrat text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
            >
              Built for deliberate practice
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {CAPABILITIES.map((cap) => (
              <Card key={cap.title} className="bg-card/90">
                <CardHeader className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Chip>{cap.tag}</Chip>
                    <cap.icon className="size-4 text-primary" aria-hidden="true" />
                  </div>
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
          <div className="space-y-2">
            <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.16em] text-primary uppercase">
              Interview modes
            </p>
            <h2
              id="modes-heading"
              className="font-montserrat text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
            >
              Practice the format you are preparing for
            </h2>
          </div>

          <div className="divide-y divide-border border border-border bg-card/90">
            {MODES.map((item) => (
              <div
                key={item.mode}
                className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-xs font-semibold tracking-wider text-foreground uppercase">
                      {item.title}
                    </h3>
                    <Chip>{item.mode}</Chip>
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
                  Practice
                </Button>
              </div>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="border border-border bg-card p-6 sm:p-10">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-widest text-primary uppercase">
                <Terminal className="size-3.5" aria-hidden="true" />
                Ready when you are
              </div>
              <h2 className="font-montserrat text-xl font-semibold text-foreground sm:text-2xl">
                Run a mock interview in under 10 minutes
              </h2>
              <p className="max-w-xl text-sm text-muted-foreground">
                New accounts start with free credits. Review your strengths, tighten weak answers,
                and track progress over time.
              </p>
            </div>
            <Button
              type="button"
              size="lg"
              onClick={handlePrimaryAction}
              className="shrink-0 self-start sm:self-center"
            >
              {userData ? "Start new session" : "Get started"}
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
