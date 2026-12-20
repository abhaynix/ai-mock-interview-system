import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Download, Plus } from "lucide-react";
import api from "../api";
import { exportAllInterviewsPdf, exportInterviewPdf } from "../utils/exportPdf";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState, ErrorState, ListCardSkeleton } from "@/components/shared/StateBlocks";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Chip } from "@/components/ui/chip";
import { Alert, AlertDescription } from "@/components/ui/alert";

const formatMode = (mode) => {
  if (mode === "HR") return "Behavioral";
  if (mode === "SystemDesign") return "System Design";
  return mode || "Interview";
};

export default function InterviewHistory() {
  const navigate = useNavigate();
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [exportingId, setExportingId] = useState(null);
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .get(`/api/interview/history?page=${page}`)
      .then(({ data }) => {
        if (!active) return;
        setError("");
        setResult(data);
      })
      .catch(() => {
        if (active) setError("Could not load interview history. Refresh the page or try again.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page]);

  const handlePageChange = (nextPage) => {
    setLoading(true);
    setPage(nextPage);
  };

  const fetchReport = async (id) => (await api.get(`/api/interview/${id}`)).data;

  const handleExportOne = async (id) => {
    if (exportingId) return;
    setExportingId(id);
    setExportError("");
    try {
      await exportInterviewPdf(await fetchReport(id));
    } catch (err) {
      console.error("PDF export failed:", err);
      setExportError("Could not create the PDF for that interview. Please try again.");
    } finally {
      setExportingId(null);
    }
  };

  const handleExportAll = async () => {
    if (exportingId) return;
    setExportingId("all");
    setExportError("");
    try {
      const completed = [];
      let nextPage = 1;
      let pages = 1;
      do {
        const { data } = await api.get(`/api/interview/history?page=${nextPage}&limit=50`);
        pages = data.pages || 1;
        completed.push(...data.items.filter((i) => i.status === "complete"));
        nextPage += 1;
      } while (nextPage <= pages);

      if (!completed.length) {
        setExportError("There are no completed interviews to export yet.");
        return;
      }

      const reports = new Array(completed.length);
      let cursor = 0;
      const worker = async () => {
        while (cursor < completed.length) {
          const i = cursor++;
          reports[i] = await fetchReport(completed[i]._id);
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, completed.length) }, worker));
      await exportAllInterviewsPdf(reports);
    } catch (err) {
      console.error("PDF export failed:", err);
      setExportError("Could not create the PDF. Please try again.");
    } finally {
      setExportingId(null);
    }
  };

  const handleResume = (interviewId) => {
    sessionStorage.setItem("activeInterviewId", interviewId);
    navigate("/interview");
  };

  return (
    <div className="wrap py-8 sm:py-10 space-y-6">
      <PageHeader
        kicker="Your practice"
        title="Interview history"
        description="Review past sessions, resume incomplete interviews, or export reports to PDF."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={handleExportAll}
              disabled={Boolean(exportingId) || !result?.total}
              aria-busy={exportingId === "all"}
            >
              <Download className="size-3.5" aria-hidden="true" />
              {exportingId === "all" ? "Preparing PDF…" : "Export all (PDF)"}
            </Button>
            <Button
              render={
                <Link
                  to="/interview"
                  onClick={() => sessionStorage.removeItem("activeInterviewId")}
                />
              }
            >
              <Plus className="size-3.5" aria-hidden="true" />
              New interview
            </Button>
          </>
        }
      />

      {exportError && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{exportError}</AlertDescription>
        </Alert>
      )}

      {error ? (
        <ErrorState message={error} />
      ) : loading || !result ? (
        <ListCardSkeleton rows={5} label="Loading your interviews…" />
      ) : result.items.length ? (
        <Card className="reveal">
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {result.items.map((item) => (
                <li
                  key={item._id}
                  className="flex flex-wrap items-center justify-between gap-4 px-6 py-5 transition-colors hover:bg-muted/30"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="min-w-0 break-words font-medium text-foreground">{item.role}</span>
                      <Chip>{formatMode(item.mode)}</Chip>
                    </div>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      {new Date(item.createdAt).toLocaleString()} ·{" "}
                      <span className="capitalize">{item.status}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <Badge
                      variant={item.status === "complete" ? "outline" : "secondary"}
                      className="tabular-nums"
                    >
                      {item.status === "complete"
                        ? `${Number(item.finalScore).toFixed(1)}/10`
                        : "In progress"}
                    </Badge>

                    {item.status === "complete" && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => handleExportOne(item._id)}
                        disabled={Boolean(exportingId)}
                        aria-label={`Download PDF for ${item.role} interview`}
                      >
                        <Download className="size-3" aria-hidden="true" />
                        {exportingId === item._id ? "Preparing…" : "PDF"}
                      </Button>
                    )}

                    {item.status === "complete" ? (
                      <Button
                        variant="outline"
                        size="xs"
                        render={<Link to={`/report/${item._id}`} />}
                      >
                        View report
                        <ArrowRight className="size-3" aria-hidden="true" />
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="xs"
                        onClick={() => handleResume(item._id)}
                      >
                        Resume
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border px-6 py-4">
              <span className="text-xs tabular-nums text-muted-foreground">
                Page {result.page} of {Math.max(1, result.pages)} ({result.total} total)
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => handlePageChange(page - 1)}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= result.pages || loading}
                  onClick={() => handlePageChange(page + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        <EmptyState
          title="No interviews yet"
          description="Start your first mock interview to build your practice history."
          action={<Button render={<Link to="/interview" />}>Start one now</Button>}
        />
      )}
    </div>
  );
}
