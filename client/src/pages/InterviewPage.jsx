import { useEffect, useState } from "react";
import api from "../api";
import Step1SetUp from "../components/Step1SetUp";
import Step2Interview from "../components/Step2Interview";
import Step3Report from "../components/Step3Report";

const ACTIVE_INTERVIEW_KEY = "activeInterviewId";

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
      <div className="min-h-screen bg-gray-50 dark:bg-gray-800/60 flex items-center justify-center text-gray-600 dark:text-gray-400">
        Restoring your active interview session…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-800/60">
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
