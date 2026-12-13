import { useState } from "react";
import CopySummaryButton from "./CopySummaryButton.jsx";
import { buildReportEntry } from "../utils/reportHistory";

const PRIMARY_BUTTON =
  "min-h-11 px-5 rounded-xl bg-emerald-600 text-sm font-semibold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-700 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 cursor-pointer";

function Step3Report({ report, interviewData, onPracticeAgain }) {
  const [entry] = useState(() => buildReportEntry(report, interviewData));

  return (
    <div
      className="w-full max-w-3xl min-w-0 mx-auto p-4 sm:p-6"
      role="region"
      aria-label="Interview report"
    >
      <div className="bg-white rounded-3xl shadow-2xl shadow-emerald-900/5 ring-1 ring-black/5 p-6 sm:p-8">
        <span className="text-xs font-semibold uppercase tracking-[0.15em] text-emerald-600">
          Step 3 of 3
        </span>
        <h2 className="mt-2 text-2xl font-bold tracking-tight text-gray-900">
          Interview Report
        </h2>

        <dl className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
          {[
            ["Overall", entry.finalScore],
            ["Confidence", entry.confidence],
            ["Communication", entry.communication],
            ["Correctness", entry.correctness],
          ].map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse rounded-2xl border border-gray-200 bg-gray-50 p-4">
              <dt className="text-xs text-gray-500">{label}</dt>
              <dd className="text-2xl font-bold text-emerald-600 tabular-nums">{value ?? "-"}</dd>
            </div>
          ))}
        </dl>

        <ol className="mt-6 space-y-3">
          {entry.questions.map((q, i) => (
            <li key={i} className="rounded-2xl border border-gray-200 p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="font-medium text-gray-800">
                  {i + 1}. {q.question}
                </p>
                <span className="shrink-0 text-sm font-semibold text-emerald-700 tabular-nums">
                  {q.score ?? 0}/10
                </span>
              </div>
              <p className="mt-2 text-sm text-gray-500">{q.feedback || "No answer submitted."}</p>
            </li>
          ))}
        </ol>

        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" onClick={onPracticeAgain} className={PRIMARY_BUTTON}>
            Practice Again
          </button>
          <CopySummaryButton entry={entry} />
        </div>
      </div>
    </div>
  );
}

export default Step3Report;
