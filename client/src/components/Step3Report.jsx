import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { exportInterviewPdf } from "../utils/exportPdf";

const average = (items, key) => {
  const values = items
    .map((item) => Number(item[key]))
    .filter((value) => Number.isFinite(value));
  return values.length
    ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1)
    : null;
};

const dedupeList = (items) => {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
};

function Metric({ label, value, suffix = "/ 10", subtext = "" }) {
  return (
    <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 sm:p-5 shadow-xs">
      <p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-gray-900 dark:text-gray-100">
        {value == null ? "Unavailable" : `${value}${suffix}`}
      </p>
      {subtext && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{subtext}</p>}
    </div>
  );
}

export default function Step3Report({
  report = null,
  interviewData = null,
  loading = false,
  error = "",
  onRetake = null,
}) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState("all");
  const [expandedIndex, setExpandedIndex] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  if (loading) {
    return (
      <section className="mx-auto max-w-5xl px-5 py-16 text-center text-gray-600 dark:text-gray-400">
        Loading interview report…
      </section>
    );
  }

  if (error) {
    return (
      <section className="mx-auto max-w-5xl px-5 py-16">
        <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-white dark:bg-gray-900 p-8">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Report unavailable</h1>
          <p className="mt-3 text-gray-600 dark:text-gray-400">{error}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
              to="/history"
            >
              Return to interview history
            </Link>
            <Link
              className="rounded-lg border border-gray-300 dark:border-gray-600 px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
              to="/dashboard"
            >
              Go to dashboard
            </Link>
          </div>
        </div>
      </section>
    );
  }

  if (!report) {
    return (
      <section className="mx-auto max-w-5xl px-5 py-16">
        <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-8">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">No report data</h1>
          <p className="mt-3 text-gray-600 dark:text-gray-400">Complete an interview to see its detailed results.</p>
          <button
            type="button"
            className="mt-6 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 cursor-pointer"
            onClick={() => navigate("/interview")}
          >
            Start an interview
          </button>
        </div>
      </section>
    );
  }

  const questions = report.questionWiseScore || report.questions || [];
  const totalQuestions = report.totalQuestions ?? questions.length;
  const answered =
    report.answeredQuestions ??
    questions.filter((q) => q.answered ?? Boolean(q.answer && String(q.answer).trim())).length;
  const unanswered = report.unansweredQuestions ?? Math.max(0, totalQuestions - answered);

  const score = Number(report.finalScore);
  const hasScore = Number.isFinite(score);
  const percentage = hasScore ? `${Math.round(score * 10)}%` : "Unavailable";

  const computedTotalScore = questions.reduce(
    (sum, q) => sum + (Number.isFinite(Number(q.score)) ? Number(q.score) : 0),
    0,
  );
  const totalScore = report.totalScore ?? (questions.length ? computedTotalScore : null);
  const maxScore = report.maxScore ?? totalQuestions * 10;

  const duration =
    report.durationSeconds == null
      ? "Unavailable"
      : `${Math.floor(report.durationSeconds / 60)}m ${report.durationSeconds % 60}s`;

  const techAccuracy =
    report.technicalAccuracy ?? average(questions, "technicalAccuracy") ?? average(questions, "correctness");
  const relevance = report.relevance ?? average(questions, "relevance");
  const completeness = report.completeness ?? average(questions, "completeness");
  const communication = report.communication ?? average(questions, "communication");

  const overallStrengths = report.overallStrengths?.length
    ? report.overallStrengths
    : dedupeList(questions.flatMap((q) => q.strengths || []));
  const areasToImprove = report.areasToImprove?.length
    ? report.areasToImprove
    : dedupeList(questions.flatMap((q) => q.weaknesses || []));
  const recommendedTopics = report.recommendedTopics?.length
    ? report.recommendedTopics
    : dedupeList(questions.flatMap((q) => q.suggestions || []));

  const filteredQuestions = questions
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => {
      const isAnswered = item.answered ?? Boolean(item.answer && String(item.answer).trim());
      if (filter === "answered") return isAnswered;
      if (filter === "unanswered") return !isAnswered;
      return true;
    });

  const handleExport = async () => {
    if (!report || exporting) return;
    setExporting(true);
    setExportError("");
    try {
      await exportInterviewPdf({
        ...report,
        role: report.role || interviewData?.role,
        mode: report.mode || interviewData?.mode,
        experience: report.experience || interviewData?.experience,
      });
    } catch (err) {
      console.error("PDF export failed:", err);
      setExportError("Could not create the PDF. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  const handleStartNew = () => {
    if (onRetake) {
      onRetake();
    } else {
      navigate("/interview");
    }
  };

  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-10 sm:px-8 space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-5 rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs">
        <div>
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">Interview report</p>
          <h1 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-gray-900 dark:text-gray-100">
            {report.role || interviewData?.role || "Interview Results"}
          </h1>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
            {report.mode || interviewData?.mode || "Interview"}
            {report.experience || interviewData?.experience
              ? ` · ${report.experience || interviewData?.experience}`
              : ""}
            {" · "}
            <span className="capitalize">{report.status || "complete"}</span>
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleExport}
            disabled={!report || exporting}
            aria-busy={exporting}
            className="rounded-xl border border-emerald-700 dark:border-emerald-500 px-4 py-2.5 text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {exporting ? "Preparing PDF..." : "Export PDF"}
          </button>
          <button
            type="button"
            onClick={handleStartNew}
            className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 transition cursor-pointer"
          >
            Retake interview
          </button>
          <Link
            to="/history"
            className="rounded-xl border border-gray-300 dark:border-gray-600 px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition"
          >
            View history
          </Link>
        </div>
        {exportError && (
          <p role="alert" className="w-full text-sm text-red-600 dark:text-red-400">
            {exportError}
          </p>
        )}
      </header>

      {/* Overall performance */}
      <section aria-label="Overall performance">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">Overall performance</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric
            label="Total score"
            value={totalScore != null ? `${totalScore} / ${maxScore}` : null}
            suffix=""
            subtext={`Average: ${hasScore ? `${score.toFixed(1)} / 10` : "Unavailable"}`}
          />
          <Metric
            label="Score percentage"
            value={percentage}
            suffix=""
            subtext={`Status: ${report.status || "complete"}`}
          />
          <Metric
            label="Questions answered"
            value={`${answered} / ${totalQuestions}`}
            suffix=""
            subtext={`${unanswered} unanswered`}
          />
          <Metric label="Interview duration" value={duration} suffix="" />
        </div>
      </section>

      {/* Performance breakdown */}
      <section aria-label="Performance breakdown">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">Performance breakdown</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="Technical accuracy" value={techAccuracy} />
          <Metric label="Relevance" value={relevance} />
          <Metric label="Completeness" value={completeness} />
          <Metric label="Communication" value={communication} />
        </div>
      </section>

      {/* Additional insights */}
      {(overallStrengths.length > 0 || areasToImprove.length > 0 || recommendedTopics.length > 0) && (
        <section aria-label="Additional insights" className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 p-5">
            <h2 className="text-base font-semibold text-emerald-900 dark:text-emerald-200">Overall strengths</h2>
            {overallStrengths.length ? (
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-emerald-900 dark:text-emerald-200">
                {overallStrengths.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">No strengths recorded for this session.</p>
            )}
          </div>

          <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/30 p-5">
            <h2 className="text-base font-semibold text-amber-900 dark:text-amber-200">Areas to improve</h2>
            {areasToImprove.length ? (
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-amber-900 dark:text-amber-200">
                {areasToImprove.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">No weaknesses recorded for this session.</p>
            )}
          </div>

          <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-5">
            <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Recommended topics & advice</h2>
            {recommendedTopics.length ? (
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-gray-700 dark:text-gray-300">
                {recommendedTopics.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">No specific study topics recorded.</p>
            )}
          </div>
        </section>
      )}

      {/* Question-by-question feedback */}
      <section aria-label="Question feedback" className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 dark:border-gray-700 pb-4">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Question-by-question feedback</h2>
          <div className="flex gap-2" role="group" aria-label="Filter questions">
            {[
              { id: "all", label: `All (${questions.length})` },
              { id: "answered", label: `Answered (${answered})` },
              { id: "unanswered", label: `Unanswered (${unanswered})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                  filter === tab.id
                    ? "bg-emerald-700 text-white"
                    : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredQuestions.length === 0 ? (
          <p className="py-8 text-sm text-gray-600 dark:text-gray-400">No questions match the selected filter.</p>
        ) : (
          <div className="divide-y divide-gray-200 dark:divide-gray-700">
            {filteredQuestions.map(({ item, idx }) => {
              const isExpanded = expandedIndex === idx || expandedIndex === -1;
              return (
                <article key={item._id || idx} className="py-5">
                  <button
                    type="button"
                    onClick={() => setExpandedIndex(isExpanded ? -2 : idx)}
                    aria-expanded={isExpanded}
                    className="w-full text-left flex flex-wrap items-baseline justify-between gap-2 cursor-pointer"
                  >
                    <h3 className="font-semibold text-gray-900 dark:text-gray-100">
                      {idx + 1}. {item.question || `Question ${idx + 1}`}
                    </h3>
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                      <span className="capitalize">{item.difficulty || "Difficulty unavailable"}</span>
                      {" · "}
                      {item.score == null ? "Score unavailable" : `${item.score}/10`}
                      {" · "}
                      <span className="text-emerald-700 dark:text-emerald-400">{isExpanded ? "Hide" : "Review"}</span>
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="mt-4 space-y-3 text-sm leading-6 text-gray-700 dark:text-gray-300">
                      <p className="whitespace-pre-wrap rounded-xl bg-gray-50 dark:bg-gray-800/60 p-3.5 border border-gray-100 dark:border-gray-800">
                        <span className="font-semibold text-gray-900 dark:text-gray-100">Your answer: </span>
                        {item.answer || "No answer provided"}
                      </p>
                      <p>
                        <span className="font-semibold text-gray-900 dark:text-gray-100">AI feedback: </span>
                        {item.feedback || "Feedback unavailable"}
                      </p>
                      {item.strengths?.length > 0 && (
                        <p>
                          <span className="font-semibold text-emerald-800 dark:text-emerald-300">Strengths: </span>
                          {item.strengths.join(" · ")}
                        </p>
                      )}
                      {item.weaknesses?.length > 0 && (
                        <p>
                          <span className="font-semibold text-amber-800 dark:text-amber-300">Weaknesses: </span>
                          {item.weaknesses.join(" · ")}
                        </p>
                      )}
                      {item.suggestions?.length > 0 && (
                        <p>
                          <span className="font-semibold text-gray-900 dark:text-gray-100">Suggestions: </span>
                          {item.suggestions.join(" · ")}
                        </p>
                      )}
                      {item.suggestedAnswer && (
                        <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900 p-3.5">
                          <p className="font-semibold text-emerald-900 dark:text-emerald-200">Suggested improved answer</p>
                          <p className="mt-1 text-emerald-950 dark:text-emerald-100">{item.suggestedAnswer}</p>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <footer className="flex flex-wrap gap-3 pt-2">
        <button
          type="button"
          onClick={handleStartNew}
          className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 transition cursor-pointer"
        >
          Start another interview
        </button>
        <Link
          to="/dashboard"
          className="rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition"
        >
          Dashboard
        </Link>
        <Link
          to="/"
          className="rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-4 py-2.5 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition"
        >
          Return home
        </Link>
      </footer>
    </main>
  );
}
