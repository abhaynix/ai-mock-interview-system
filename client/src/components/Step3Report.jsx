import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Download, RotateCcw } from "lucide-react";
import { exportInterviewPdf } from "../utils/exportPdf";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/StateBlocks";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Level } from "@/components/ui/level";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";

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

function MetricCard({ label, value, suffix = "/ 10", subtext = "" }) {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="text-[13px] font-medium tracking-normal text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tracking-[-0.02em] tabular-nums text-foreground">
          {value == null ? "Unavailable" : `${value}${suffix}`}
        </p>
        {subtext && <p className="mt-1 text-xs tabular-nums text-muted-foreground">{subtext}</p>}
      </CardContent>
    </Card>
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
      <div className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6">
        <LoadingState label="Loading interview report…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6">
        <ErrorState
          title="Report unavailable"
          message={error}
          action={
            <div className="flex flex-wrap gap-3">
              <Button render={<Link to="/history" />}>Return to interview history</Button>
              <Button variant="outline" render={<Link to="/dashboard" />}>
                Go to dashboard
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  if (!report) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6">
        <EmptyState
          title="No report data"
          description="Complete an interview to see its detailed results."
          action={
            <Button type="button" onClick={() => navigate("/interview")}>
              Start an interview
            </Button>
          }
        />
      </div>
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
    report.technicalAccuracy ??
    average(questions, "technicalAccuracy") ??
    average(questions, "correctness");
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
    <div className="report-page mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-10 space-y-8">
      <PageHeader
        kicker="Interview report"
        title={report.role || interviewData?.role || "Interview Results"}
        description={
          <>
            {report.mode || interviewData?.mode || "Interview"}
            {report.experience || interviewData?.experience
              ? ` · ${report.experience || interviewData?.experience}`
              : ""}
            {" · "}
            <span className="capitalize">{report.status || "complete"}</span>
          </>
        }
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={handleExport}
              disabled={!report || exporting}
              aria-busy={exporting}
            >
              <Download className="size-3.5" aria-hidden="true" />
              {exporting ? "Preparing PDF…" : "Export PDF"}
            </Button>
            <Button type="button" onClick={handleStartNew}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Retake interview
            </Button>
            <Button variant="outline" render={<Link to="/history" />}>
              View history
            </Button>
          </>
        }
      />

      {exportError && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{exportError}</AlertDescription>
        </Alert>
      )}

      {/* Overall performance */}
      <section aria-label="Overall performance" className="space-y-4">
        <h2 className="text-sm font-semibold tracking-[-0.01em] text-muted-foreground">
          Overall performance
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Total score"
            value={totalScore != null ? `${totalScore} / ${maxScore}` : null}
            suffix=""
            subtext={`Average: ${hasScore ? `${score.toFixed(1)} / 10` : "Unavailable"}`}
          />
          <MetricCard
            label="Score percentage"
            value={percentage}
            suffix=""
            subtext={`Status: ${report.status || "complete"}`}
          />
          <MetricCard
            label="Questions answered"
            value={`${answered} / ${totalQuestions}`}
            suffix=""
            subtext={`${unanswered} unanswered`}
          />
          <MetricCard label="Interview duration" value={duration} suffix="" />
        </div>
      </section>

      {/* Performance breakdown */}
      <section aria-label="Performance breakdown" className="space-y-4">
        <h2 className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
          Performance breakdown
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard label="Technical accuracy" value={techAccuracy} />
          <MetricCard label="Relevance" value={relevance} />
          <MetricCard label="Completeness" value={completeness} />
          <MetricCard label="Communication" value={communication} />
        </div>
      </section>

      {/* Insights */}
      {(overallStrengths.length > 0 ||
        areasToImprove.length > 0 ||
        recommendedTopics.length > 0) && (
        <section aria-label="Additional insights" className="grid gap-4 md:grid-cols-3">
          <Card className="border-l-2 border-l-primary">
            <CardHeader>
              <CardTitle>Overall strengths</CardTitle>
            </CardHeader>
            <CardContent>
              {overallStrengths.length ? (
                <ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">
                  {overallStrengths.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No strengths recorded for this session.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Areas to improve</CardTitle>
            </CardHeader>
            <CardContent>
              {areasToImprove.length ? (
                <ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">
                  {areasToImprove.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No weaknesses recorded for this session.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recommended topics</CardTitle>
            </CardHeader>
            <CardContent>
              {recommendedTopics.length ? (
                <ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">
                  {recommendedTopics.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No specific study topics recorded.
                </p>
              )}
            </CardContent>
          </Card>
        </section>
      )}

      {/* Question-by-question feedback */}
      <Card>
        <CardHeader className="flex flex-col gap-4 border-b border-border sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="font-montserrat text-lg normal-case tracking-tight">
            Question-by-question feedback
          </CardTitle>
          <Tabs value={filter} onValueChange={setFilter}>
            <TabsList>
              <TabsTrigger value="all">All ({questions.length})</TabsTrigger>
              <TabsTrigger value="answered">Answered ({answered})</TabsTrigger>
              <TabsTrigger value="unanswered">Unanswered ({unanswered})</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardHeader>

        <CardContent className="p-0">
          {filteredQuestions.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              No questions match the selected filter.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {filteredQuestions.map(({ item, idx }) => {
                const isExpanded = expandedIndex === idx || expandedIndex === -1;
                const diff = item.difficulty?.toLowerCase();
                const validDiff =
                  diff === "easy" || diff === "medium" || diff === "hard" ? diff : null;

                return (
                  <article key={item._id || idx} className="p-6">
                    <button
                      type="button"
                      onClick={() => setExpandedIndex(isExpanded ? -2 : idx)}
                      aria-expanded={isExpanded}
                      className="flex w-full flex-wrap items-baseline justify-between gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <h3 className="font-montserrat text-sm font-semibold text-foreground sm:text-base">
                        <span className="font-mono text-primary mr-2">
                          {String(idx + 1).padStart(2, "0")}.
                        </span>
                        {item.question || `Question ${idx + 1}`}
                      </h3>
                      <div className="flex items-center gap-3 text-xs">
                        {validDiff && <Level level={validDiff} />}
                        <Badge variant="outline" className="font-mono tabular-nums">
                          {item.score == null ? "N/A" : `${item.score}/10`}
                        </Badge>
                        <span className="font-semibold tracking-wider text-link uppercase">
                          {isExpanded ? "Hide" : "Review"}
                        </span>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted-foreground">
                        <div className="border border-border bg-muted/40 p-4 text-foreground whitespace-pre-wrap">
                          <span className="block mb-1 text-[0.6875rem] font-semibold tracking-widest text-muted-foreground uppercase">
                            Your answer
                          </span>
                          {item.answer || "No answer provided"}
                        </div>

                        <p>
                          <span className="font-semibold text-foreground">AI feedback: </span>
                          {item.feedback || "Feedback unavailable"}
                        </p>

                        {item.strengths?.length > 0 && (
                          <p>
                            <span className="font-semibold text-foreground">Strengths: </span>
                            {item.strengths.join(" · ")}
                          </p>
                        )}

                        {item.weaknesses?.length > 0 && (
                          <p>
                            <span className="font-semibold text-foreground">Weaknesses: </span>
                            {item.weaknesses.join(" · ")}
                          </p>
                        )}

                        {item.suggestions?.length > 0 && (
                          <p>
                            <span className="font-semibold text-foreground">Suggestions: </span>
                            {item.suggestions.join(" · ")}
                          </p>
                        )}

                        {item.suggestedAnswer && (
                          <div className="border-l-2 border-primary bg-accent/30 p-4">
                            <p className="text-xs font-semibold tracking-wider text-foreground uppercase">
                              Suggested improved answer
                            </p>
                            <p className="mt-1.5 text-sm text-foreground">
                              {item.suggestedAnswer}
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <footer className="flex flex-wrap gap-3 pt-2">
        <Button type="button" onClick={handleStartNew}>
          Start another interview
        </Button>
        <Button variant="outline" render={<Link to="/dashboard" />}>
          Dashboard
        </Button>
        <Button variant="outline" render={<Link to="/" />}>
          Return home
        </Button>
      </footer>
    </div>
  );
}
