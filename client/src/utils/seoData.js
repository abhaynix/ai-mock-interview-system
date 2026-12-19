// Per-route metadata for crawlers and share previews. Pure data and functions,
// no imports, so it runs under `node --test` as well as in the browser.
export const SITE_URL = "https://interview.exdevx.in";
export const DEFAULT_BRAND = "PrepVisor";
export const OG_IMAGE_PATH = "/og-image.png";

const PUBLIC_PAGES = {
  "/": {
    title: (brand) => `${brand} — AI Mock Interviews Built From Your Resume`,
    description:
      "Upload your resume, answer five timed AI interview questions by voice or text, and get a scored report with model answers. Start free with 100 credits.",
  },
  "/connect": {
    title: (brand) => `Contact and Support — ${brand}`,
    description:
      "Get help with billing, bug reports, privacy and data requests, or project collaboration from the PrepVisor team.",
  },
  "/privacy-policy": {
    title: (brand) => `Privacy Policy — ${brand}`,
    description:
      "How PrepVisor collects, processes, protects and deletes your account, resume, voice, interview and payment information.",
  },
  "/terms-of-service": {
    title: (brand) => `Terms of Service — ${brand}`,
    description:
      "Terms for using PrepVisor, covering accounts, acceptable use, interview credits, referrals and the AI evaluation disclaimer.",
  },
  "/refund-policy": {
    title: (brand) => `Refund Policy — ${brand}`,
    description:
      "Refund terms for PrepVisor credit packs bought through Razorpay, including failed, duplicate and uncredited payments.",
  },
};

// Signed-in app screens, the sign-in page and unknown paths stay out of the index.
const PRIVATE_TITLES = {
  "/auth": "Sign in",
  "/dashboard": "Dashboard",
  "/interview": "Interview",
  "/history": "Interview history",
  "/profile": "Profile",
  "/settings": "Account settings",
  "/referrals": "Referrals",
  "/report": "Interview report",
  "/admin": "Admin",
};

export function normalizePath(pathname) {
  const clean = String(pathname || "/").split(/[?#]/)[0] || "/";
  if (clean.length > 1 && clean.endsWith("/")) return clean.slice(0, -1);
  return clean;
}

export function getRouteSeo(pathname, brand = DEFAULT_BRAND) {
  const path = normalizePath(pathname);
  const page = PUBLIC_PAGES[path];
  if (page) {
    return {
      title: page.title(brand),
      description: page.description,
      canonical: path === "/" ? `${SITE_URL}/` : `${SITE_URL}${path}`,
      noindex: false,
    };
  }
  const root = `/${path.split("/")[1] || ""}`;
  const privateTitle = PRIVATE_TITLES[root];
  return {
    title: privateTitle ? `${privateTitle} — ${brand}` : `Page not found — ${brand}`,
    description: PUBLIC_PAGES["/"].description,
    canonical: null,
    noindex: true,
  };
}
