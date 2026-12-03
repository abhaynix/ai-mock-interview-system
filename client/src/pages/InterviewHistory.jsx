import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api";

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
        if (active) setError("Could not load interview history.");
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

  const handleResume = (interviewId) => {
    sessionStorage.setItem("activeInterviewId", interviewId);
    navigate("/interview");
  };

  return (
    <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-gray-200 bg-white p-6 sm:p-8 shadow-xs">
        <div>
          <p className="text-sm font-medium text-emerald-700">Your practice</p>
          <h1 className="mt-2 text-2xl sm:text-3xl font-semibold text-gray-900">
            Interview history
          </h1>
        </div>
        <Link
          to="/interview"
          onClick={() => sessionStorage.removeItem("activeInterviewId")}
          className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 transition"
        >
          New interview
        </Link>
      </header>

      <section className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-8 shadow-xs">
        {error ? (
          <p className="py-6 text-red-700" role="alert">
            {error}
          </p>
        ) : loading || !result ? (
          <p className="py-6 text-gray-600">Loading your interviews…</p>
        ) : result.items.length ? (
          <>
            <ul className="divide-y divide-gray-200 border-b border-gray-200">
              {result.items.map((item) => (
                <li
                  key={item._id}
                  className="flex flex-wrap items-center justify-between gap-4 py-5"
                >
                  <div>
                    <p className="font-medium text-gray-900">
                      {item.role} · {formatMode(item.mode)}
                    </p>
                    <p className="mt-1 text-sm text-gray-500">
                      {new Date(item.createdAt).toLocaleString()} ·{" "}
                      <span className="capitalize">{item.status}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-sm font-medium text-gray-700">
                      {item.status === "complete"
                        ? `${Number(item.finalScore).toFixed(1)}/10`
                        : "In progress"}
                    </span>
                    {item.status === "complete" ? (
                      <Link
                        to={`/report/${item._id}`}
                        className="text-sm font-medium text-emerald-700 hover:underline"
                      >
                        View report
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleResume(item._id)}
                        className="text-sm font-medium text-emerald-700 hover:underline cursor-pointer"
                      >
                        Resume
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex items-center justify-between">
              <span className="text-sm text-gray-600">
                Page {result.page} of {Math.max(1, result.pages)} ({result.total} total)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  onClick={() => handlePageChange(page - 1)}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= result.pages || loading}
                  onClick={() => handlePageChange(page + 1)}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : (
          <p className="py-6 text-gray-600">
            No interviews yet.{" "}
            <Link to="/interview" className="text-emerald-700 underline">
              Start one now.
            </Link>
          </p>
        )}
      </section>
    </main>
  );
}
