import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import CopySummaryButton from "../components/CopySummaryButton.jsx";
import { loadHistory } from "../utils/reportHistory";

const PRIMARY_LINK =
  "inline-flex min-h-11 items-center justify-center px-5 rounded-xl bg-emerald-600 text-sm font-semibold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-700 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2";

function InterviewReport() {
  const userId = useSelector((state) => state.user.userData?._id);
  const history = userId ? loadHistory(userId) : [];

  return (
    <div className="w-full max-w-3xl min-w-0 mx-auto p-4 sm:p-6">
      <h1 className="text-2xl font-bold tracking-tight text-gray-900">Interview History</h1>
      <p className="mt-1 text-sm text-gray-500">Reports saved on this device.</p>

      {history.length === 0 ? (
        <div className="mt-6 rounded-3xl bg-white p-8 text-center shadow-xl ring-1 ring-black/5">
          <h2 className="text-lg font-semibold text-gray-800">
            {userId ? "No interviews yet" : "Sign in to see your reports"}
          </h2>
          <p className="mt-2 mb-5 text-sm text-gray-500">
            Finish a mock interview and your report will show up here.
          </p>
          <Link to="/interview" className={PRIMARY_LINK}>
            Start Your First Interview
          </Link>
        </div>
      ) : (
        <>
          <ul className="mt-6 space-y-3">
            {history.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow ring-1 ring-black/5">
                <div className="min-w-0">
                  <p className="break-words font-semibold text-gray-800">
                    {[entry.role, entry.mode].filter(Boolean).join(" · ") || "Mock interview"}
                  </p>
                  <p className="text-sm text-gray-500">
                    {new Date(entry.date).toLocaleDateString()} · Score {entry.finalScore ?? "-"}/10
                  </p>
                </div>
                <CopySummaryButton entry={entry} />
              </li>
            ))}
          </ul>
          <Link to="/interview" className={`mt-6 ${PRIMARY_LINK}`}>
            Practice Again
          </Link>
        </>
      )}
    </div>
  );
}

export default InterviewReport;
