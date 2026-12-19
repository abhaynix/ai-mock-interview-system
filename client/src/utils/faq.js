// Single source for the home page FAQ. The same questions and answers are
// rendered on the page and mirrored in the FAQPage JSON-LD in index.html;
// seo.test.js fails if the two drift apart.
export const FAQ = [
  {
    question: "What is PrepVisor?",
    answer:
      "PrepVisor is an AI mock interview platform. You upload your resume as a PDF, answer five timed questions about your own projects by voice or text, and get a scored report with strengths, gaps and a suggested answer for every question.",
  },
  {
    question: "How does the AI mock interview work?",
    answer:
      "Upload your resume once and PrepVisor saves your target role, experience, skills and projects. It then asks five timed questions that run from easy to hard and match your stack, with at least two about your own projects. When you finish, you get a report for the whole session.",
  },
  {
    question: "How much does PrepVisor cost?",
    answer:
      "There is no subscription. New accounts start with 100 free credits and one session uses 50, so you can run two sessions for free. You earn 200 more credits each time a friend joins through your referral link, you can buy credit packs when they are on sale, and credits never expire. Reading your resume PDF costs no credits.",
  },
  {
    question: "Which interview rounds can I practise?",
    answer:
      "You can choose a technical round, a behavioral round or a system design round. The technical round covers language fundamentals, debugging and implementation trade-offs. The behavioral round uses STAR-style prompts about your past projects. The system design round covers scaling, caching, data modeling and architecture.",
  },
  {
    question: "How are my answers scored?",
    answer:
      "Every answer is scored out of ten on technical accuracy, relevance, completeness, communication and confidence. The report also lists strengths and gaps and gives a suggested answer, and you can export the full report as a PDF.",
  },
  {
    question: "Can I answer by voice?",
    answer:
      "Yes. You can speak your answers using your browser's speech-to-text, or type them if you prefer.",
  },
];
