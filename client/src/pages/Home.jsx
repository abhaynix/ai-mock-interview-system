import { lazy, Suspense, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import api from "../api";
import { selectUser } from "../redux/userSlice";
import { CreditsFrame, ModeFrame, ResumeFrame, RubricFrame, VoiceFrame } from "../components/home/Frames";
import { Showcase } from "../components/home/Showcase";
import { FAQ } from "../seo/siteSeo";

const AuthModel = lazy(() => import("../components/AuthModel"));
const BuyCreditsModal = lazy(() => import("../components/BuyCreditsModal"));
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const DISMISS_PROFILE_PROMPT_KEY = "dismissProfilePrompt";

const STEPS = [
  {
    title: "Upload your resume once",
    description:
      "We read your target role, experience, skills and projects into a saved profile. Reading the PDF costs no credits.",
  },
  {
    title: "Answer five timed questions",
    description:
      "Questions run from easy to hard and match your stack. At least two refer to your own projects. Speak with browser speech-to-text, or type.",
  },
  {
    title: "Review the report",
    description:
      "Every answer gets a score, strengths, gaps and a suggested answer. Export the full report as a PDF.",
  },
];

const ROUNDS = [
  {
    mode: "Technical",
    title: "Technical round",
    description: "Language fundamentals, debugging scenarios and implementation trade-offs for your stack.",
  },
  {
    mode: "Behavioral",
    title: "Behavioral round",
    description: "STAR-style prompts about ownership, conflict and decisions from your past projects.",
  },
  {
    mode: "System Design",
    title: "System design round",
    description: "Scaling, caching, data modeling and architecture trade-offs for your experience level.",
  },
];

const sectionClass =
  "section-lazy flex min-h-[calc(100svh-var(--nav-h))] items-center border-b border-border py-20 lg:py-28";
const h2Class =
  "text-xl leading-snug font-semibold tracking-[-0.005em] text-foreground md:text-[32px] md:leading-[1.25]";

function Home() {
  const userData = useSelector(selectUser);
  const [showAuth, setShowAuth] = useState(false);
  const [showBuyCredits, setShowBuyCredits] = useState(false);
  const [packs, setPacks] = useState({ loading: true, items: [] });
  const [profilePromptDismissed, setProfilePromptDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_PROFILE_PROMPT_KEY) === "1";
    } catch {
      return false;
    }
  });
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    api
      .get("/api/payment/packs")
      .then(({ data }) => {
        if (!active) return;
        const items = data?.configured && Array.isArray(data.packs) ? data.packs : [];
        setPacks({ loading: false, items });
      })
      .catch(() => {
        if (active) setPacks({ loading: false, items: [] });
      });
    return () => {
      active = false;
    };
  }, []);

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

  const handleBuyCredits = () => {
    if (!userData) {
      setShowAuth(true);
      return;
    }
    setShowBuyCredits(true);
  };

  return (
    <>
      {showProfilePrompt && (
        <section aria-label="Saved profile" className="border-b border-border bg-card">
          <div className="wrap flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[15px] text-foreground">
              <Badge variant="secondary" className="mr-2 tabular-nums">
                {userData?.profileCompleteness ?? 0}% complete
              </Badge>
              Upload your resume to fill your saved profile and start future sessions in one click.
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <Button type="button" size="sm" onClick={() => navigate("/profile")}>
                Complete profile
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={handleDismissProfilePrompt}>
                Do this later
              </Button>
            </div>
          </div>
        </section>
      )}

      {/* App.jsx supplies <main>; every part of it here is a <section>. */}
        {/* Hero: alone on the first screen */}
        <section className="flex min-h-[calc(100svh-var(--nav-h))] items-center border-b border-border py-16 lg:py-20">
          <div className="wrap grid items-start gap-12 lg:grid-cols-12 lg:gap-x-6">
            <div data-enter className="space-y-6 lg:col-span-5">
              <h1 style={{ "--i": 0 }} className="display text-balance text-foreground md:!text-[56px]">
                Mock interviews built from your resume
              </h1>
              <p style={{ "--i": 1 }} className="max-w-xl text-lg leading-[1.56] text-muted-foreground">
                Upload a PDF, then answer five timed questions about your own projects, by voice or
                text. Every answer is scored on five measures and comes with a model answer.
              </p>
              <div style={{ "--i": 2 }} className="flex flex-col gap-3 pt-2 sm:flex-row">
                <Button type="button" size="lg" onClick={handlePrimaryAction} className="min-h-11 sm:min-h-0">
                  {userData ? "Start a 5-question interview" : "Start a mock interview"}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={handleSecondaryAction}
                  className="min-h-11 sm:min-h-0"
                >
                  {userData ? "Open dashboard" : "Sign in with Google"}
                </Button>
              </div>
              <p style={{ "--i": 3 }} className="text-[13px] text-[var(--tertiary-foreground)]">
                New accounts start with 100 free credits. A session uses 50.
              </p>
            </div>
            <div data-enter className="lg:col-span-6 lg:col-start-7">
              <VoiceFrame style={{ "--i": 2 }} />
            </div>
          </div>
        </section>

        {/* Showcase: try the product in place */}
        <section aria-labelledby="showcase-heading" className="section-lazy border-b border-border py-20 lg:py-28">
          <div className="wrap space-y-10">
            <h2 id="showcase-heading" className={`${h2Class} max-w-2xl`}>
              See one answer scored before you spend a credit
            </h2>
            <Showcase />
          </div>
        </section>

        {/* How it works */}
        <section aria-labelledby="how-heading" className={sectionClass}>
          <div className="wrap grid items-start gap-12 lg:grid-cols-12 lg:gap-x-6">
            <div className="space-y-10 lg:col-span-5">
              <h2 id="how-heading" className={h2Class}>
                From PDF to scored report in three steps
              </h2>
              <ol className="space-y-6">
                {STEPS.map((step, index) => (
                  <li key={step.title} className="grid grid-cols-[2rem_1fr] gap-x-3">
                    <span className="font-mono text-[15px] tabular-nums text-[var(--tertiary-foreground)]">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div className="space-y-1.5">
                      <h3 className="text-base font-semibold text-foreground">{step.title}</h3>
                      <p className="max-w-lg text-base leading-relaxed text-muted-foreground">
                        {step.description}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <div className="lg:col-span-6 lg:col-start-7">
              <ResumeFrame />
            </div>
          </div>
        </section>

        {/* Rubric */}
        <section aria-labelledby="rubric-heading" className={sectionClass}>
          <div className="wrap grid items-start gap-12 lg:grid-cols-12 lg:gap-x-6">
            <div className="space-y-6 lg:col-span-5">
              <h2 id="rubric-heading" className={h2Class}>
                The report scores every answer on five measures
              </h2>
              <p className="max-w-lg text-base leading-relaxed text-muted-foreground">
                Technical accuracy, relevance, completeness, communication and confidence, each out
                of ten. New sessions skip topics from your last 15 questions, so you keep practising
                new ground. Past sessions stay in your history, and you can resume an unfinished one.
              </p>
            </div>
            <div className="lg:col-span-6 lg:col-start-7">
              <RubricFrame />
            </div>
          </div>
        </section>

        {/* Rounds */}
        <section aria-labelledby="rounds-heading" className={sectionClass}>
          <div className="wrap grid items-start gap-12 lg:grid-cols-12 lg:gap-x-6">
            <div className="space-y-10 lg:col-span-5">
              <h2 id="rounds-heading" className={h2Class}>
                Choose a technical, behavioral or system design round
              </h2>
              <ul className="divide-y divide-border border-y border-border">
                {ROUNDS.map((round) => (
                  <li key={round.mode}>
                    <button
                      type="button"
                      onClick={handlePrimaryAction}
                      aria-label={`Start ${round.title.toLowerCase()}`}
                      className="group flex min-h-11 w-full items-center justify-between gap-6 py-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="space-y-1">
                        <span className="block text-base font-semibold text-foreground">{round.title}</span>
                        <span className="block text-[15px] leading-relaxed text-muted-foreground">
                          {round.description}
                        </span>
                      </span>
                      <ArrowRight
                        className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-1 group-hover:text-foreground motion-reduce:transition-none"
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="lg:col-span-6 lg:col-start-7">
              <ModeFrame />
            </div>
          </div>
        </section>

        {/* Credits and close */}
        <section aria-labelledby="credits-heading" className="section-lazy flex min-h-[calc(100svh-var(--nav-h))] items-center py-20 lg:py-28">
          <div className="wrap grid items-start gap-12 lg:grid-cols-12 lg:gap-x-6">
            <div className="space-y-6 lg:col-span-6">
              <h2 id="credits-heading" className={h2Class}>
                Credits pay for each session, with no subscription
              </h2>
              <p className="max-w-lg text-base leading-relaxed text-muted-foreground">
                A session uses 50 credits. New accounts get 100, enough for two sessions, and you
                earn 200 more each time a friend joins through your referral link. Buy more when
                you need them. Credits never expire.
              </p>
              <div className="flex flex-col gap-3 pt-2 sm:flex-row">
                <Button type="button" size="lg" onClick={handlePrimaryAction} className="min-h-11 sm:min-h-0">
                  {userData ? "Start a new session" : "Get 100 free credits"}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
                {userData && (
                  <Button type="button" variant="outline" size="lg" onClick={handleBuyCredits} className="min-h-11 sm:min-h-0">
                    Buy credits
                  </Button>
                )}
              </div>
            </div>
            <div className="space-y-8 lg:col-span-6 lg:col-start-7">
              <CreditsFrame />
              {packs.loading ? null : packs.items.length > 0 ? (
                <ul className="divide-y divide-border border-y border-border">
                  {packs.items.map((pack) => (
                    <li key={pack.id} className="flex items-baseline justify-between gap-6 py-5">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-base font-semibold text-foreground">{pack.name}</p>
                          {(pack.badge || pack.highlight) && (
                            <Badge variant={pack.highlight ? "default" : "secondary"}>
                              {pack.badge || "Most Popular"}
                            </Badge>
                          )}
                        </div>
                        <p className="text-[15px] tabular-nums text-muted-foreground">
                          {pack.credits} credits &middot; {Math.floor(pack.credits / 50)} sessions
                        </p>
                      </div>
                      <p className="font-mono text-xl font-medium tabular-nums text-foreground">
                        &#8377;{pack.amountInr}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-base leading-relaxed text-muted-foreground">
                  Credit packs are not on sale right now. Your free credits and referral credits
                  still work.
                </p>
              )}
            </div>
          </div>
        </section>

        {/* FAQ: same copy as the FAQPage JSON-LD in index.html (src/seo/siteSeo.js) */}
        <section aria-labelledby="faq-heading" className="section-lazy border-t border-border py-20 lg:py-28">
          <div className="wrap grid items-start gap-12 lg:grid-cols-12 lg:gap-x-6">
            <div className="lg:col-span-5">
              <h2 id="faq-heading" className={h2Class}>
                Questions about the mock interview
              </h2>
            </div>
            <dl className="divide-y divide-border border-y border-border lg:col-span-6 lg:col-start-7">
              {FAQ.map((item) => (
                <div key={item.question} className="space-y-2 py-5">
                  <dt>
                    <h3 className="text-base font-semibold text-foreground">{item.question}</h3>
                  </dt>
                  <dd className="max-w-lg text-base leading-relaxed text-muted-foreground">{item.answer}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

      {showAuth && (
        <Suspense fallback={null}>
          <AuthModel onClose={() => setShowAuth(false)} />
        </Suspense>
      )}
      {showBuyCredits && (
        <Suspense fallback={null}>
          <BuyCreditsModal onClose={() => setShowBuyCredits(false)} />
        </Suspense>
      )}
    </>
  );
}

export default Home;
