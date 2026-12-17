import { useEffect, useState } from "react";
import api from "../api";
import Step1SetUp from "../components/Step1SetUp";
import Step2Interview from "../components/Step2Interview";
import Step3Report from "../components/Step3Report";
import { LoadingState } from "@/components/shared/StateBlocks";

const ACTIVE_INTERVIEW_KEY = "activeInterviewId";

const INTERVIEW_STEPS = [
  { id: 1, label: "Setup" },
  { id: 2, label: "Interview" },
  { id: 3, label: "Report" },
];

function InterviewPage() {
  const [step, setStep] = useState(1);
  const [interviewData, setInterviewData] = useState(null);
  const [initialIndex, setInitialIndex] = useState(0);
  const [report, setReport] = useState(null);
  const [restoring, setRestoring] = useState(() =>
    Boolean(sessionStorage.getItem(ACTIVE_INTERVIEW_KEY)),
  );

  useEffect(() => {
    const savedId = sessionStorage.getItem(ACTIVE_INTERVIEW_KEY);
    if (!savedId) return;

    let active = true;
    api
      .get(`/api/interview/${savedId}`)
      .then(({ data }) => {
        if (!active) return;
        if (data?.status === "Incomplete" && Array.isArray(data.questions) && data.questions.length) {
          const nextUnanswered = data.questions.findIndex(
            (q) => !q.answered && q.feedback !== "No answer provided",
          );
          if (nextUnanswered !== -1) {
            setInterviewData({
              interviewId: data._id,
              questions: data.questions,
              role: data.role,
              experience: data.experience,
              mode: data.mode,
            });
            setInitialIndex(nextUnanswered);
            setStep(2);
            return;
          }
        }
        sessionStorage.removeItem(ACTIVE_INTERVIEW_KEY);
      })
      .catch(() => {
        sessionStorage.removeItem(ACTIVE_INTERVIEW_KEY);
      })
      .finally(() => {
        if (active) setRestoring(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleStart = (data) => {
    if (data?.interviewId) {
      sessionStorage.setItem(ACTIVE_INTERVIEW_KEY, data.interviewId);
    }
    setInterviewData(data);
    setInitialIndex(0);
    setReport(null);
    setStep(2);
  };

  const handleFinish = (reportData) => {
    sessionStorage.removeItem(ACTIVE_INTERVIEW_KEY);
    setReport(reportData);
    setStep(3);
  };

  const handleRetake = () => {
    sessionStorage.removeItem(ACTIVE_INTERVIEW_KEY);
    setReport(null);
    setInterviewData(null);
    setInitialIndex(0);
    setStep(1);
  };

  if (restoring) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-16 sm:px-6">
        <LoadingState label="Restoring your active interview session…" />
      </div>
    );
  }

  return (
    <div className="flex-1 bg-background">
      {/* Compact step indicator */}
      <div className="glass-surface border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <ol
            aria-label="Interview progress"
            className="flex items-center gap-4 sm:gap-8"
          >
            {INTERVIEW_STEPS.map((item) => {
              const isCurrent = step === item.id;
              const isDone = step > item.id;
              return (
                <li
                  key={item.id}
                  aria-current={isCurrent ? "step" : undefined}
                  className={`flex items-center gap-2 text-[13px] font-medium tracking-normal ${
                    isCurrent
                      ? "text-foreground"
                      : isDone
                        ? "text-primary"
                        : "text-muted-foreground"
                  }`}
                >
                  <span
                    className={`flex size-5 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums ${
                      isCurrent
                        ? "bg-primary text-primary-foreground"
                        : isDone
                          ? "border border-primary text-primary"
                          : "border border-border text-muted-foreground"
                    }`}
                  >
                    {item.id}
                  </span>
                  <span>{item.label}</span>
                </li>
              );
            })}
          </ol>
          <span className="hidden text-xs tabular-nums text-muted-foreground sm:inline">
            Step {step} of 3
          </span>
        </div>
      </div>

      {step === 1 && <Step1SetUp onStart={handleStart} />}

      {step === 2 && (
        <Step2Interview
          interviewData={interviewData}
          initialIndex={initialIndex}
          onFinish={handleFinish}
        />
      )}

      {step === 3 && (
        <Step3Report
          report={report}
          interviewData={interviewData}
          onRetake={handleRetake}
        />
      )}
    </div>
  );
}

export default InterviewPage;
