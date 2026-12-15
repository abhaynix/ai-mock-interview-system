import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api";
import { exportAllInterviewsPdf, exportInterviewPdf } from "../utils/exportPdf";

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
  const [exportingId, setExportingId] = useState(null); // interview id, or "all"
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

  // The list is paginated and carries no answers, so gather every completed
  // interview's full report first, a few requests at a time.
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
    <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs">
        <div>
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">Your practice</p>
          <h1 className="mt-2 text-2xl sm:text-3xl font-semibold text-gray-900 dark:text-gray-100">
            Interview history
          </h1>
        </div>
        <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handleExportAll}
          disabled={Boolean(exportingId) || !result?.total}
          aria-busy={exportingId === "all"}
          className="rounded-xl border border-emerald-700 dark:border-emerald-500 px-4 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {exportingId === "all" ? "Preparing PDF..." : "Export All (PDF)"}
        </button>
        <Link
          to="/interview"
          onClick={() => sessionStorage.removeItem("activeInterviewId")}
          className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 transition"
        >
          New interview
        </Link>
        </div>
        {exportError && (
          <p role="alert" className="w-full text-sm text-red-600 dark:text-red-400">
            {exportError}
          </p>
        )}
      </header>

      <section className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs">
        {error ? (
          <p className="py-6 text-red-700 dark:text-red-400" role="alert">
            {error}
          </p>
        ) : loading || !result ? (
          <p className="py-6 text-gray-600 dark:text-gray-400">Loading your interviews…</p>
        ) : result.items.length ? (
          <>
            <ul className="divide-y divide-gray-200 dark:divide-gray-700 border-b border-gray-200 dark:border-gray-700">
              {result.items.map((item) => (
                <li
                  key={item._id}
                  className="flex flex-wrap items-center justify-between gap-4 py-5"
                >
                  <div>
                    <p className="font-medium text-gray-900 dark:text-gray-100">
                      {item.role} · {formatMode(item.mode)}
                    </p>
                    <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                      {new Date(item.createdAt).toLocaleString()} ·{" "}
                      <span className="capitalize">{item.status}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                      {item.status === "complete"
                        ? `${Number(item.finalScore).toFixed(1)}/10`
                        : "In progress"}
                    </span>
                    {item.status === "complete" && (
                      <button
                        type="button"
                        onClick={() => handleExportOne(item._id)}
                        disabled={Boolean(exportingId)}
                        aria-label={`Download PDF for ${item.role} interview`}
                        className="text-sm font-medium text-gray-600 dark:text-gray-300 hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {exportingId === item._id ? "Preparing…" : "Export PDF"}
                      </button>
                    )}
                    {item.status === "complete" ? (
                      <Link
                        to={`/report/${item._id}`}
                        className="text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                      >
                        View report
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleResume(item._id)}
                        className="text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Resume
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex items-center justify-between">
              <span className="text-sm text-gray-600 dark:text-gray-400">
                Page {result.page} of {Math.max(1, result.pages)} ({result.total} total)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  onClick={() => handlePageChange(page - 1)}
                  className="rounded-lg border border-gray-300 dark:border-gray-600 px-3 py-2 text-sm disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= result.pages || loading}
                  onClick={() => handlePageChange(page + 1)}
                  className="rounded-lg border border-gray-300 dark:border-gray-600 px-3 py-2 text-sm disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : (
          <p className="py-6 text-gray-600 dark:text-gray-400">
            No interviews yet.{" "}
            <Link to="/interview" className="text-emerald-700 dark:text-emerald-400 underline">
              Start one now.
            </Link>
          </p>
        )}
      </section>
    </main>
  );
}
