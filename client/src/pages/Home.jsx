import { useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  FileText,
  Mic,
  Volume2,
} from "lucide-react";
import AuthModel from "../components/AuthModel";
import BuyCreditsModal from "../components/BuyCreditsModal";
import { appConfig } from "../config";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const DISMISS_PROFILE_PROMPT_KEY = "dismissProfilePrompt";

const MODES = [
  {
    name: "Technical",
    description: "Work through coding questions and engineering trade-offs.",
  },
  {
    name: "Behavioral",
    description: "Practice explaining decisions, ownership, and collaboration.",
  },
  {
    name: "System Design",
    description: "Talk through architecture, scale, and design choices.",
  },
];

const RUBRIC_ITEMS = [
  "Technical accuracy",
  "Relevance",
  "Completeness",
  "Communication",
  "Confidence",
];

function Home() {
  const { userData } = useSelector((state) => state.user);
  const [showAuth, setShowAuth] = useState(false);
  const [showBuyCredits, setShowBuyCredits] = useState(false);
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

  const handleStart = () => {
    if (!userData) {
      setShowAuth(true);
      return;
    }
    sessionStorage.removeItem("activeInterviewId");
    navigate("/interview");
  };

  const handleDashboard = () => {
    if (!userData) {
      setShowAuth(true);
      return;
    }
    navigate("/dashboard");
  };

  const handleBuyCredits = () => {
    if (!userData) {
      setShowAuth(true);
      return;
    }
    setShowBuyCredits(true);
  };

  return (
    <div className="landing-page flex-1">
      {showProfilePrompt && (
        <div className="landing-notice">
          <div className="landing-container flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="landing-notice__progress tabular-nums">
                {userData?.profileCompleteness ?? 0}%
              </span>
              <p className="text-sm text-foreground">
                Add your resume to finish your interview profile.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => navigate("/profile")}
              >
                Complete profile
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleDismissProfilePrompt}
              >
                Dismiss
              </Button>
            </div>
          </div>
        </div>
      )}

      <section className="landing-hero" data-enter>
        <div className="landing-container landing-hero__grid">
          <div className="landing-hero__copy">
            <p className="landing-eyebrow">
              <span className="landing-eyebrow__mark" aria-hidden="true" />
              AI mock interviews
            </p>
            <h1>Practice for the interview you want.</h1>
            <p className="landing-hero__lead">
              Prepare for technical, behavioral, and system design interviews
              with questions shaped by your resume and feedback on every answer.
            </p>
            <div className="landing-actions">
              <Button type="button" size="lg" onClick={handleStart}>
                {userData ? "Start an interview" : "Start practicing"}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={handleDashboard}
              >
                {userData ? "Open dashboard" : "Sign in"}
              </Button>
            </div>
            <p className="landing-hero__fact">
              One five-question interview uses 50 credits.
            </p>
          </div>

          <div
            className="voice-preview"
            role="img"
            aria-label="Interview preview with a technical question, voice activity, and answer transcript"
          >
            <div className="voice-preview__top">
              <div className="voice-preview__brand">
                <span className="voice-preview__brand-mark" aria-hidden="true">
                  {appConfig.brandName.slice(0, 1)}
                </span>
                <span>{appConfig.brandName}</span>
              </div>
              <span className="voice-preview__session">Interview session</span>
            </div>

            <div className="voice-preview__body">
              <div className="voice-preview__meta">
                <span className="voice-preview__live">
                  <span aria-hidden="true" />
                  Voice interview
                </span>
                <span>Current question</span>
              </div>
              <p className="voice-preview__question">
                How do you investigate a slow render in a React application?
              </p>

              <div className="voice-preview__controls">
                <div className="voice-preview__orb" aria-hidden="true">
                  <Mic className="size-5" />
                </div>
                <div className="voice-preview__wave" aria-hidden="true">
                  {Array.from({ length: 31 }, (_, index) => (
                    <span
                      key={index}
                      style={{
                        "--wave-index": index,
                        "--wave-height": `${8 + ((index * 3) % 9) * 4}px`,
                      }}
                    />
                  ))}
                </div>
                <Volume2
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </div>

              <div className="voice-preview__transcript">
                <span className="voice-preview__transcript-label">
                  Your answer
                </span>
                <p>
                  Speak your answer and the transcript will appear here.
                </p>
                <span className="voice-preview__cursor" aria-hidden="true" />
              </div>
            </div>
            <div className="voice-preview__bottom">
              <span>Listening</span>
              <span>Your turn</span>
            </div>
          </div>
        </div>
      </section>

      <section className="landing-section landing-workflow">
        <div className="landing-container">
          <div className="landing-section__heading">
            <p className="landing-eyebrow">From resume to review</p>
            <h2>A focused practice session.</h2>
            <p>
              Bring the experience you already have. {appConfig.brandName} turns
              it into questions, a live session, and feedback you can use.
            </p>
          </div>

          <div className="workflow-grid">
            <article className="workflow-step">
              <span className="workflow-step__number">01</span>
              <FileText className="workflow-step__icon" aria-hidden="true" />
              <h3>Set your context</h3>
              <p>
                Upload a PDF resume or enter a role, experience level, and
                skills yourself.
              </p>
            </article>
            <article className="workflow-step">
              <span className="workflow-step__number">02</span>
              <Mic className="workflow-step__icon" aria-hidden="true" />
              <h3>Answer five questions</h3>
              <p>
                Work through a timed interview by speaking or typing your
                answers.
              </p>
            </article>
            <article className="workflow-step">
              <span className="workflow-step__number">03</span>
              <Check className="workflow-step__icon" aria-hidden="true" />
              <h3>Review your feedback</h3>
              <p>
                Read per-question feedback and export your report as a PDF.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="landing-section landing-evaluation">
        <div className="landing-container landing-evaluation__grid">
          <div className="landing-section__heading">
            <p className="landing-eyebrow">A useful review</p>
            <h2>See what each answer covered.</h2>
            <p>
              Feedback is organized around the same rubric across your
              responses, with strengths, gaps, and a suggested answer where
              available.
            </p>
          </div>

          <Card className="rubric-preview">
            <CardContent className="space-y-0 p-0">
              <div className="rubric-preview__header">
                <div>
                  <span className="rubric-preview__label">
                    Answer evaluation
                  </span>
                  <h3>Review criteria</h3>
                </div>
                <span className="rubric-preview__icon" aria-hidden="true">
                  <Check className="size-4" />
                </span>
              </div>
              <ul>
                {RUBRIC_ITEMS.map((item, index) => (
                  <li key={item}>
                    <span className="rubric-preview__index">
                      0{index + 1}
                    </span>
                    <span>{item}</span>
                    <span className="rubric-preview__line" aria-hidden="true" />
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="landing-section landing-modes">
        <div className="landing-container">
          <div className="landing-section__heading">
            <p className="landing-eyebrow">Choose a round</p>
            <h2>Practice the conversation ahead.</h2>
            <p>
              Pick a mode that matches the interview you are preparing for.
            </p>
          </div>
          <div className="mode-list">
            {MODES.map((mode) => (
              <article className="mode-row" key={mode.name}>
                <h3>{mode.name}</h3>
                <p>{mode.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="landing-section landing-credits">
        <div className="landing-container landing-credits__inner">
          <div>
            <p className="landing-eyebrow">Credits</p>
            <h2>Pay for practice as you need it.</h2>
            <p>
              Each five-question interview uses 50 credits. Choose from the
              available one-time credit packs in your account.
            </p>
          </div>
          <div className="landing-credits__actions">
            <span className="landing-credits__amount">50</span>
            <span className="landing-credits__unit">credits per interview</span>
            <Button type="button" size="lg" onClick={handleBuyCredits}>
              View credit packs
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
            <span className="landing-credits__note">
              New accounts receive 100 credits.
            </span>
          </div>
        </div>
      </section>

      <section className="landing-close">
        <div className="landing-container landing-close__inner">
          <div>
            <p className="landing-eyebrow">Interview practice</p>
            <h2>Make your next answer easier to find.</h2>
          </div>
          <Button type="button" size="lg" onClick={handleStart}>
            {userData ? "Start an interview" : "Start practicing"}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </section>

      {showAuth && <AuthModel onClose={() => setShowAuth(false)} />}
      {showBuyCredits && (
        <BuyCreditsModal onClose={() => setShowBuyCredits(false)} />
      )}
    </div>
  );
}

export default Home;
