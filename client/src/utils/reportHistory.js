// Past reports, kept on this device: the API has no history endpoint.
const MAX_ENTRIES = 20;
const keyFor = (userId) => `interview-history:${userId}`;

export const loadHistory = (userId) => {
  try {
    const entries = JSON.parse(localStorage.getItem(keyFor(userId)));
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
};

export const saveToHistory = (userId, entry) => {
  if (!userId) return;
  try {
    const entries = [entry, ...loadHistory(userId)].slice(0, MAX_ENTRIES);
    localStorage.setItem(keyFor(userId), JSON.stringify(entries));
  } catch {
    // Storage full or blocked: the on-screen report still works
  }
};

// Flattens the /finish response plus client-side feedback into what we display
export const buildReportEntry = (report, interviewData) => ({
  id: interviewData?.interviewId,
  date: new Date().toISOString(),
  role: interviewData?.role || "",
  mode: interviewData?.mode || "",
  finalScore: report?.finalScore,
  confidence: report?.confidence,
  communication: report?.communication,
  correctness: report?.correctness,
  questions: (interviewData?.questions || []).map((q, i) => ({
    question: q.question,
    score: report?.questionWiseScore?.[i]?.score,
    feedback: report?.review?.[i]?.feedback || "",
  })),
});

export const formatReportSummary = (entry) =>
  [
    `AI Mock Interview Report (${new Date(entry.date).toLocaleDateString()})`,
    [entry.role, entry.mode].filter(Boolean).join(" · "),
    `Overall: ${entry.finalScore ?? "-"}/10`,
    `Confidence: ${entry.confidence ?? "-"} | Communication: ${entry.communication ?? "-"} | Correctness: ${entry.correctness ?? "-"}`,
    "",
    ...(entry.questions || []).map(
      (q, i) =>
        `Q${i + 1}. ${q.question}\nScore: ${q.score ?? "-"}/10${q.feedback ? `\nFeedback: ${q.feedback}` : ""}`,
    ),
  ]
    .filter((line, i) => line || i > 1)
    .join("\n");
