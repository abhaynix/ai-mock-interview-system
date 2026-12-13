import React, { useState } from "react";
import { useSelector } from "react-redux";
import Step1SetUp from "../components/Step1SetUp";
import Step2Interview from "../components/Step2Interview";
import Step3Report from "../components/Step3Report";
import { buildReportEntry, saveToHistory } from "../utils/reportHistory";

function InterviewPage() {
  const [step, setStep] = useState(1);
  const [interviewData, setInterviewData] = useState(null);
  const [report, setReport] = useState(null);
  const userId = useSelector((state) => state.user.userData?._id);

  return (
      <div className="min-h-screen bg-gray-50">
        {step === 1 && (
            <Step1SetUp
                onStart={(data) => {
                  setInterviewData(data);
                  setStep(2);
                }}
            />
        )}

        {step === 2 && (
            <Step2Interview
                interviewData={interviewData}
                onFinish={(reportData) => {
                  saveToHistory(userId, buildReportEntry(reportData, interviewData));
                  setReport(reportData);
                  setStep(3);
                }}
            />
        )}

        {step === 3 && (
            <Step3Report
                report={report}
                interviewData={interviewData}
                onPracticeAgain={() => {
                  setInterviewData(null);
                  setReport(null);
                  setStep(1);
                }}
            />
        )}
      </div>
  );
}

export default InterviewPage;
