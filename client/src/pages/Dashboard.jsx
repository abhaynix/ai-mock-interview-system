import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import api from "../api";
import { setUserData } from "../redux/userSlice";

const formatMode = (mode) => {
  if (mode === "HR") return "Behavioral";
  if (mode === "SystemDesign") return "System Design";
  return mode || "Interview";
};

export default function Dashboard() {
  const user = useSelector((state) => state.user.userData);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .get("/api/interview/dashboard")
      .then(({ data: result }) => {
        if (!active) return;
        setData(result);
        if (user && typeof result?.credits === "number" && result.credits !== user.credits) {
          dispatch(setUserData({ ...user, credits: result.credits }));
        }
      })
      .catch(() => {
        if (active) setError("Could not load your interview summary. Refresh the page or try again.");
      });
    return () => {
      active = false;
    };
  }, [dispatch, user]);

  const handleResume = (interviewId) => {
    sessionStorage.setItem("activeInterviewId", interviewId);
    navigate("/interview");
  };

  return (
    <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8 space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs">
        <div>
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">Candidate dashboard</p>
          <h1 className="mt-2 text-2xl sm:text-3xl font-semibold text-gray-900 dark:text-gray-100">
            Welcome, {user?.name || "Candidate"}
          </h1>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
            Track your available credits, completed sessions, and recent interview reports.
          </p>
        </div>
        <Link
          to="/interview"
          onClick={() => sessionStorage.removeItem("activeInterviewId")}
          className="rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 transition"
        >
          Start interview
        </Link>
      </header>

      {error ? (
        <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-white dark:bg-gray-900 p-6 text-red-700 dark:text-red-400" role="alert">
          {error}
        </div>
      ) : !data ? (
        <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-8 text-gray-600 dark:text-gray-400">
          Loading your dashboard…
        </div>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 shadow-xs">
              <p className="text-sm text-gray-500 dark:text-gray-400">Available credits</p>
              <p className="mt-2 text-3xl font-semibold text-gray-900 dark:text-gray-100">
                {data.credits ?? user?.credits ?? 0}
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">50 credits per interview</p>
            </div>
            <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 shadow-xs">
              <p className="text-sm text-gray-500 dark:text-gray-400">Completed interviews</p>
              <p className="mt-2 text-3xl font-semibold text-gray-900 dark:text-gray-100">
                {data.completedInterviews}
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{data.totalInterviews} total started</p>
            </div>
            <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 shadow-xs">
              <p className="text-sm text-gray-500 dark:text-gray-400">Average performance</p>
              <p className="mt-2 text-3xl font-semibold text-gray-900 dark:text-gray-100">
                {data.completedInterviews ? `${data.averageScore}/10` : "No scores yet"}
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Across completed sessions</p>
            </div>
          </section>

          <section className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs">
            <div className="flex items-baseline justify-between mb-4">
              <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Recent interviews</h2>
              <Link to="/history" className="text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:underline">
                View all history
              </Link>
            </div>

            {data.recent.length ? (
              <ul className="divide-y divide-gray-200 dark:divide-gray-700 border-t border-gray-200 dark:border-gray-700">
                {data.recent.map((item) => (
                  <li
                    key={item._id}
                    className="flex flex-wrap items-center justify-between gap-3 py-4"
                  >
                    <div>
                      <p className="font-medium text-gray-900 dark:text-gray-100">
                        {item.role} · {formatMode(item.mode)}
                      </p>
                      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                        {new Date(item.createdAt).toLocaleDateString()} ·{" "}
                        <span className="capitalize">{item.status}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                        {item.status === "complete"
                          ? `${Number(item.finalScore).toFixed(1)}/10`
                          : "In progress"}
                      </span>
                      {item.status === "complete" ? (
                        <Link
                          className="text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                          to={`/report/${item._id}`}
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
            ) : (
              <p className="mt-4 text-sm text-gray-600 dark:text-gray-400">
                No interviews yet. Start one to see your results here.
              </p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
