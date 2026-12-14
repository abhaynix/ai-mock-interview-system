// Client-side PDF export. jsPDF is imported on demand so it only downloads
// when someone actually exports, and nothing runs on the server.

const MARGIN = 48;
const GREEN = [4, 120, 87];
const DARK = [17, 24, 39];
const MUTED = [107, 114, 128];
const LINE = [209, 213, 219];

// jsPDF's built-in fonts cover Latin-1 only. Map common typography to ASCII
// and replace anything else so the text never turns into garbled glyphs.
const clean = (value) =>
  String(value ?? "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[•·●]/g, "-")
    .replace(/\t/g, "  ")
    .replace(/\r/g, "")
    // eslint-disable-next-line no-control-regex
    .replace(/[^\u0009\u000A -ÿ]/g, "?");

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const fmtScore = (value, max = 10) => {
  const n = num(value);
  return n == null ? "N/A" : `${Number.isInteger(n) ? n : n.toFixed(1)}/${max}`;
};
const fmtDate = (value) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "N/A";
};
const modeLabel = (mode) =>
  mode === "HR" ? "Behavioral" : mode === "SystemDesign" ? "System Design" : mode || "Interview";
const slug = (value) =>
  String(value || "interview").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "interview";
const average = (items, key) => {
  const vals = items.map((i) => num(i?.[key])).filter((v) => v != null);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
};

// Accepts both the live report payload and a saved interview from the API
export function normalizeInterview(interview) {
  const i = interview || {};
  const questions = Array.isArray(i.questionWiseScore) ? i.questionWiseScore : Array.isArray(i.questions) ? i.questions : [];
  return {
    role: i.role || "Interview",
    mode: modeLabel(i.mode),
    experience: i.experience || "",
    status: i.status || "",
    date: i.completedAt || i.createdAt || null,
    finalScore: num(i.finalScore) ?? average(questions, "score"),
    confidence: num(i.confidence) ?? average(questions, "confidence"),
    communication: num(i.communication) ?? average(questions, "communication"),
    correctness:
      num(i.correctness) ?? num(i.technicalAccuracy) ?? average(questions, "correctness") ?? average(questions, "technicalAccuracy"),
    questions: questions.map((q) => ({
      question: q.question || "",
      answer: q.answer || "",
      score: num(q.score),
      feedback: q.feedback || "",
      strengths: Array.isArray(q.strengths) ? q.strengths : [],
      weaknesses: Array.isArray(q.weaknesses) ? q.weaknesses : [],
      suggestions: Array.isArray(q.suggestions) ? q.suggestions : [],
    })),
  };
}

async function createWriter() {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const width = pageW - MARGIN * 2;
  const state = { y: MARGIN };

  const ensure = (needed) => {
    if (state.y + needed > pageH - MARGIN) {
      doc.addPage();
      state.y = MARGIN;
    }
  };

  // Writes wrapped text, breaking across pages line by line
  const text = (value, { size = 10, bold = false, color = DARK, indent = 0, gap = 0 } = {}) => {
    const body = clean(value);
    if (!body) return;
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lineH = size * 1.35;
    const lines = doc.splitTextToSize(body, width - indent);
    for (const line of lines) {
      ensure(lineH);
      doc.text(line, MARGIN + indent, state.y + size);
      state.y += lineH;
    }
    state.y += gap;
  };

  const rule = () => {
    ensure(10);
    doc.setDrawColor(...LINE);
    doc.line(MARGIN, state.y + 4, pageW - MARGIN, state.y + 4);
    state.y += 12;
  };

  const space = (h) => {
    state.y += h;
  };

  const finish = (filename) => {
    const total = doc.getNumberOfPages();
    for (let p = 1; p <= total; p++) {
      doc.setPage(p);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(`Page ${p} of ${total}`, pageW - MARGIN, pageH - 24, { align: "right" });
      doc.text("PrepWise AI", MARGIN, pageH - 24);
    }
    doc.save(filename);
    return doc;
  };

  return { doc, text, rule, space, ensure, finish, state };
}

function writeScores(w, iv) {
  w.text(
    `Overall score: ${fmtScore(iv.finalScore)}`,
    { size: 13, bold: true, color: GREEN, gap: 4 },
  );
  w.text(
    `Confidence: ${fmtScore(iv.confidence)}    Communication: ${fmtScore(iv.communication)}    Correctness: ${fmtScore(iv.correctness)}`,
    { size: 10, gap: 6 },
  );
}

function writeQuestions(w, iv) {
  if (!iv.questions.length) {
    w.text("No question details were recorded for this interview.", { color: MUTED, gap: 6 });
    return;
  }
  iv.questions.forEach((q, idx) => {
    w.ensure(60);
    w.text(`Q${idx + 1}. ${q.question || "Question unavailable"}`, { size: 11, bold: true, gap: 2 });
    w.text(`Score: ${fmtScore(q.score)}`, { size: 9, bold: true, color: GREEN, gap: 3 });
    w.text("Your answer", { size: 9, bold: true, color: MUTED });
    w.text(q.answer.trim() || "No answer provided", { indent: 8, gap: 3 });
    w.text("AI feedback", { size: 9, bold: true, color: MUTED });
    w.text(q.feedback.trim() || "Feedback unavailable", { indent: 8, gap: 3 });
    if (q.strengths.length) w.text(`Strengths: ${q.strengths.join("; ")}`, { size: 9, indent: 8 });
    if (q.weaknesses.length) w.text(`Weaknesses: ${q.weaknesses.join("; ")}`, { size: 9, indent: 8 });
    if (q.suggestions.length) w.text(`Suggestions: ${q.suggestions.join("; ")}`, { size: 9, indent: 8 });
    w.space(4);
    w.rule();
  });
}

function meta(iv) {
  return [iv.mode, iv.experience, iv.status && iv.status !== "complete" ? iv.status : ""].filter(Boolean).join("  |  ");
}

export async function exportInterviewPdf(interview) {
  if (!interview) throw new Error("No interview data to export.");
  const iv = normalizeInterview(interview);
  const w = await createWriter();

  w.text("Interview Report", { size: 20, bold: true, color: GREEN, gap: 4 });
  w.text(iv.role, { size: 14, bold: true, gap: 2 });
  w.text(`${meta(iv)}${meta(iv) ? "  |  " : ""}${fmtDate(iv.date)}`, { color: MUTED, gap: 8 });
  writeScores(w, iv);
  w.rule();
  w.text("Question-by-question results", { size: 13, bold: true, gap: 6 });
  writeQuestions(w, iv);

  return w.finish(`interview-report-${slug(iv.role)}-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function exportAllInterviewsPdf(interviews) {
  const list = (Array.isArray(interviews) ? interviews : []).filter(Boolean).map(normalizeInterview);
  if (!list.length) throw new Error("No interviews to export.");
  const w = await createWriter();

  const scored = list.map((i) => i.finalScore).filter((v) => v != null);
  const avg = scored.length ? scored.reduce((a, b) => a + b, 0) / scored.length : null;

  w.text("Interview History", { size: 20, bold: true, color: GREEN, gap: 6 });
  w.text(`Total interviews: ${list.length}`, { size: 11, bold: true });
  w.text(`Average score: ${avg == null ? "N/A" : `${avg.toFixed(1)}/10`}`, { size: 11, bold: true });
  w.text(`Generated: ${fmtDate(new Date())}`, { size: 10, color: MUTED, gap: 8 });
  w.rule();

  list.forEach((iv, idx) => {
    if (idx > 0) {
      w.doc.addPage();
      w.state.y = MARGIN;
    }
    w.text(`${idx + 1}. ${iv.role}`, { size: 14, bold: true, gap: 2 });
    w.text(`${meta(iv)}${meta(iv) ? "  |  " : ""}${fmtDate(iv.date)}`, { color: MUTED, gap: 8 });
    writeScores(w, iv);
    w.rule();
    writeQuestions(w, iv);
  });

  return w.finish(`interview-history-${new Date().toISOString().slice(0, 10)}.pdf`);
}
