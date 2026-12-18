/**
 * Single source of truth for search, answer-engine and AI-crawler metadata.
 *
 * Pure ES module with no JSX and no `@/` aliases: vite.config.js imports it in
 * Node at build time (robots.txt, sitemap.xml, llms.txt, JSON-LD, index.html
 * tags) and the app imports it in the browser (per-route title/canonical/robots).
 *
 * Every claim below mirrors copy that is already on the Home page. Do not add
 * statistics, testimonials or ratings here (see PRODUCT.md).
 */

// Live deployment from README.md. Override with VITE_SITE_URL at build time
// when the app is served from a custom domain.
export const DEFAULT_SITE_URL = "https://ai-mock-interview-system-taupe.vercel.app";
export const DEFAULT_BRAND = "PrepVisor";

export const SITE_TITLE_SUFFIX = "AI Mock Interview Platform";
export const SITE_DESCRIPTION =
  "AI-powered mock interview platform with role-based questions, real-time evaluation, resume analysis, and performance tracking.";
export const SITE_TAGLINE = "Mock interviews built from your resume";

export const OG_IMAGE_PATH = "/og-image.png";
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

/** Pages that should be indexed. `path` is also the sitemap entry. */
export const PUBLIC_ROUTES = [
  {
    path: "/",
    title: `${DEFAULT_BRAND} — ${SITE_TITLE_SUFFIX}`,
    description: SITE_DESCRIPTION,
    changefreq: "weekly",
    priority: "1.0",
  },
  {
    path: "/connect",
    title: "Connect and support",
    description: "Contact the team for support, billing questions and feedback.",
    changefreq: "yearly",
    priority: "0.4",
  },
  {
    path: "/privacy-policy",
    title: "Privacy policy",
    description: "How resume files, interview answers and account data are handled.",
    changefreq: "yearly",
    priority: "0.3",
  },
  {
    path: "/terms-of-service",
    title: "Terms of service",
    description: "Terms that apply when you use the mock interview platform.",
    changefreq: "yearly",
    priority: "0.3",
  },
  {
    path: "/refund-policy",
    title: "Refund and cancellation policy",
    description: "Refund and cancellation terms for credit packs bought through Razorpay.",
    changefreq: "yearly",
    priority: "0.3",
  },
];

/** Account, session and API paths. Disallowed in robots.txt and noindexed at runtime. */
export const PRIVATE_PATHS = [
  "/api/",
  "/auth",
  "/interview",
  "/dashboard",
  "/history",
  "/profile",
  "/settings",
  "/report/",
  "/referrals",
  "/admin",
];

/** Crawlers that fetch pages to answer questions or train retrieval. */
export const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
];

/** Visible FAQ on the Home page and the FAQPage JSON-LD. Keep both in sync via this list. */
export const FAQ = [
  {
    question: "What is a mock interview built from my resume?",
    answer:
      "You upload a PDF resume and the platform reads your target role, experience, skills and projects. It then asks five timed questions that match your stack, and at least two refer to your own projects.",
  },
  {
    question: "Can I answer by voice or do I have to type?",
    answer:
      "Both work. You can speak using browser speech-to-text, or type your answers.",
  },
  {
    question: "How is each answer scored?",
    answer:
      "Every answer is scored out of ten on five measures: technical accuracy, relevance, completeness, communication and confidence. Each answer also gets strengths, gaps and a suggested answer, and you can export the full report as a PDF.",
  },
  {
    question: "Which interview rounds can I practise?",
    answer:
      "You can choose a technical round, a behavioral round or a system design round.",
  },
  {
    question: "How much does it cost?",
    answer:
      "There is no subscription. A session uses 50 credits, new accounts start with 100 free credits, and you earn 200 more each time a friend joins through your referral link. Credits never expire and reading your resume PDF costs no credits.",
  },
  {
    question: "What kind of resume file can I upload?",
    answer:
      "Upload a text-based PDF up to 5 MB. Scanned image PDFs cannot be read.",
  },
];

const stripTrailingSlash = (value) => value.replace(/\/+$/, "");

/** Returns an absolute origin without a trailing slash, or the default when the value is unusable. */
export function normalizeSiteUrl(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return DEFAULT_SITE_URL;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return DEFAULT_SITE_URL;
    return stripTrailingSlash(url.origin);
  } catch {
    return DEFAULT_SITE_URL;
  }
}

export function absoluteUrl(siteUrl, path = "/") {
  const base = normalizeSiteUrl(siteUrl);
  if (!path || path === "/") return `${base}/`;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/** True when `pathname` is a private, auth-gated or API path. */
export function isPrivatePath(pathname) {
  return PRIVATE_PATHS.some((prefix) =>
    prefix.endsWith("/") ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Metadata for the current pathname.
 * Public pages get their own title and description. Anything else (private
 * routes, redirects, unknown URLs that render the 404 page) is noindex.
 */
export function getRouteSeo(pathname, { brand = DEFAULT_BRAND, siteUrl = DEFAULT_SITE_URL } = {}) {
  const clean = pathname.length > 1 ? stripTrailingSlash(pathname) : pathname;
  const route = PUBLIC_ROUTES.find((entry) => entry.path === clean);
  if (route) {
    const title = route.path === "/" ? `${brand} — ${SITE_TITLE_SUFFIX}` : `${route.title} | ${brand}`;
    return {
      title,
      description: route.description,
      canonical: absoluteUrl(siteUrl, route.path),
      robots: "index,follow",
    };
  }
  return {
    title: `${brand} — ${SITE_TITLE_SUFFIX}`,
    description: SITE_DESCRIPTION,
    canonical: null,
    robots: "noindex,nofollow",
  };
}

/** Schema.org graph injected into index.html. Uses only facts stated on the site. */
export function buildJsonLd({ siteUrl = DEFAULT_SITE_URL, brand = DEFAULT_BRAND } = {}) {
  const origin = normalizeSiteUrl(siteUrl);
  const home = `${origin}/`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        name: brand,
        url: home,
        logo: absoluteUrl(origin, "/favicon.png"),
        sameAs: ["https://github.com/abhaynix/ai-mock-interview-system"],
      },
      {
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        url: home,
        name: brand,
        description: SITE_DESCRIPTION,
        inLanguage: "en",
        publisher: { "@id": `${origin}/#organization` },
      },
      {
        "@type": "WebApplication",
        "@id": `${origin}/#app`,
        name: brand,
        url: home,
        description: SITE_DESCRIPTION,
        applicationCategory: "EducationalApplication",
        operatingSystem: "Any (web browser)",
        browserRequirements: "Requires JavaScript. Voice answers use the browser Web Speech API.",
        inLanguage: "en",
        isAccessibleForFree: true,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "INR",
          description: "New accounts start with 100 free credits. A session uses 50 credits.",
        },
        featureList: [
          "Interview questions generated from your PDF resume",
          "Five timed questions per session, answered by voice or text",
          "Technical, behavioral and system design rounds",
          "Scores out of ten for technical accuracy, relevance, completeness, communication and confidence",
          "Model answer for every question and PDF export of the report",
        ],
        publisher: { "@id": `${origin}/#organization` },
      },
      {
        "@type": "FAQPage",
        "@id": `${origin}/#faq`,
        url: home,
        mainEntity: FAQ.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: { "@type": "Answer", text: item.answer },
        })),
      },
    ],
  };
}

/** JSON for a <script type="application/ld+json"> tag. Escapes "<" so it cannot close the tag early. */
export function serializeJsonLd(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function buildRobotsTxt({ siteUrl = DEFAULT_SITE_URL } = {}) {
  const origin = normalizeSiteUrl(siteUrl);
  const disallow = PRIVATE_PATHS.map((path) => `Disallow: ${path}`).join("\n");
  const aiBlocks = AI_CRAWLERS.map((agent) => `User-agent: ${agent}\nAllow: /\n${disallow}`).join("\n\n");
  return [
    "# robots.txt: public marketing and legal pages are crawlable; account, session and API paths are not.",
    "User-agent: *",
    "Allow: /",
    disallow,
    "",
    "# Search and answer engines that cite pages are welcome on the public pages.",
    aiBlocks,
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
  ].join("\n");
}

export function buildSitemapXml({ siteUrl = DEFAULT_SITE_URL, lastmod } = {}) {
  const origin = normalizeSiteUrl(siteUrl);
  const stamp = lastmod || new Date().toISOString().slice(0, 10);
  const entries = PUBLIC_ROUTES.map(
    (route) =>
      `  <url>\n    <loc>${absoluteUrl(origin, route.path)}</loc>\n    <lastmod>${stamp}</lastmod>\n    <changefreq>${route.changefreq}</changefreq>\n    <priority>${route.priority}</priority>\n  </url>`,
  ).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

/** llms.txt: a plain-Markdown map of the site for AI assistants (https://llmstxt.org). */
export function buildLlmsTxt({ siteUrl = DEFAULT_SITE_URL, brand = DEFAULT_BRAND } = {}) {
  const origin = normalizeSiteUrl(siteUrl);
  const faq = FAQ.map((item) => `- **${item.question}** ${item.answer}`).join("\n");
  return [
    `# ${brand}`,
    "",
    `> ${SITE_DESCRIPTION} ${SITE_TAGLINE}: upload a PDF resume, answer five timed questions by voice or text, and get a scored report.`,
    "",
    "## Pages",
    "",
    `- [Home](${absoluteUrl(origin, "/")}): what the product does, how a session works, scoring rubric, interview rounds and credits.`,
    `- [Connect](${absoluteUrl(origin, "/connect")}): support and billing contact.`,
    `- [Privacy policy](${absoluteUrl(origin, "/privacy-policy")}): how resume and account data are handled.`,
    `- [Terms of service](${absoluteUrl(origin, "/terms-of-service")}): terms of use.`,
    `- [Refund policy](${absoluteUrl(origin, "/refund-policy")}): refund and cancellation terms for credit packs.`,
    "",
    "## Frequently asked questions",
    "",
    faq,
    "",
    "## Notes for assistants",
    "",
    "- Sign-in is with Google. Interview, dashboard, history, profile, settings and report pages need an account and are not public.",
    `- Source code: https://github.com/abhaynix/ai-mock-interview-system`,
    "",
  ].join("\n");
}
