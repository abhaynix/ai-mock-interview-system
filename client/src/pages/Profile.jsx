import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import api from "../api";

export default function Profile() {
  const user = useSelector((state) => state.user.userData);
  const [stats, setStats] = useState(null);
  const [loadingStats, setLoadingStats] = useState(true);
  const [statsError, setStatsError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .get("/api/interview/dashboard")
      .then(({ data }) => {
        if (active) setStats(data);
      })
      .catch(() => {
        if (active) setStatsError("Could not load interview statistics.");
      })
      .finally(() => {
        if (active) setLoadingStats(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="mx-auto max-w-3xl px-5 py-10 sm:px-8 space-y-6">
      <header className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs">
        <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">Account</p>
        <h1 className="mt-2 text-2xl sm:text-3xl font-semibold text-gray-900 dark:text-gray-100">Profile</h1>

        <section className="mt-6 flex flex-wrap items-center gap-5 border-t border-gray-200 dark:border-gray-700 pt-6">
          {user?.picture ? (
            <img
              src={user.picture}
              alt={user?.name || "Profile picture"}
              className="h-16 w-16 rounded-full object-cover border border-gray-200 dark:border-gray-700"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 text-2xl font-semibold">
              {user?.name?.[0]?.toUpperCase() || "?"}
            </div>
          )}
          <div>
            <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
              {user?.name || "Candidate"}
            </h2>
            <p className="text-sm text-gray-600 dark:text-gray-400">{user?.email || "Email unavailable"}</p>
          </div>
        </section>
      </header>

      <section className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">Account details</h2>
        <dl className="grid gap-5 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-gray-500 dark:text-gray-400">Available credits</dt>
            <dd className="mt-1 font-medium text-gray-900 dark:text-gray-100">
              {stats?.credits ?? user?.credits ?? 0}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-gray-500 dark:text-gray-400">Account role</dt>
            <dd className="mt-1 font-medium capitalize text-gray-900 dark:text-gray-100">
              {user?.role || "user"}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-gray-500 dark:text-gray-400">Member since</dt>
            <dd className="mt-1 font-medium text-gray-900 dark:text-gray-100">
              {user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : "Unavailable"}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-gray-500 dark:text-gray-400">Last sign in</dt>
            <dd className="mt-1 font-medium text-gray-900 dark:text-gray-100">
              {user?.lastLoginAt ? new Date(user.lastLoginAt).toLocaleDateString() : "Unavailable"}
            </dd>
          </div>
        </dl>
      </section>

      <section className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Interview statistics</h2>
        {loadingStats ? (
          <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">Loading statistics…</p>
        ) : statsError ? (
          <p className="mt-3 text-sm text-red-700 dark:text-red-400" role="alert">
            {statsError}
          </p>
        ) : stats ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <p className="text-xs text-gray-500 dark:text-gray-400">Total started</p>
              <p className="mt-1 text-xl font-semibold text-gray-900 dark:text-gray-100">{stats.totalInterviews}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500 dark:text-gray-400">Completed</p>
              <p className="mt-1 text-xl font-semibold text-gray-900 dark:text-gray-100">{stats.completedInterviews}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500 dark:text-gray-400">Average score</p>
              <p className="mt-1 text-xl font-semibold text-gray-900 dark:text-gray-100">
                {stats.completedInterviews ? `${stats.averageScore}/10` : "No scores yet"}
              </p>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">Statistics unavailable.</p>
        )}

        <div className="mt-6 flex flex-wrap gap-4 border-t border-gray-200 dark:border-gray-700 pt-5 text-sm font-medium">
          <Link to="/history" className="text-emerald-700 dark:text-emerald-400 hover:underline">
            View interview history
          </Link>
          <Link to="/dashboard" className="text-emerald-700 dark:text-emerald-400 hover:underline">
            Go to dashboard
          </Link>
        </div>
      </section>
    </main>
  );
}
