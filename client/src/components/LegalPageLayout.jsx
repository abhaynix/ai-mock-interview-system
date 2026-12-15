import { useEffect } from "react";
import { Link } from "react-router-dom";
import { appConfig } from "../config";

const LEGAL_NAV = [
  { to: "/privacy-policy", label: "Privacy Policy" },
  { to: "/terms-of-service", label: "Terms of Service" },
  { to: "/refund-policy", label: "Refund Policy" },
  { to: "/connect", label: "Connect" },
];

export const LAST_UPDATED = "December 2026";

export function LegalSection({ number, heading, children }) {
  return (
    <section className="space-y-2.5">
      <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
        {number}. {heading}
      </h2>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

export default function LegalPageLayout({ kicker, title, summary, activePath, children }) {
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [activePath]);

  return (
    <div className="mx-auto max-w-3xl px-5 py-10 sm:px-8 space-y-6">
      <header className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs">
        <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{kicker}</p>
        <h1 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-gray-900 dark:text-gray-100">
          {title}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-gray-600 dark:text-gray-400">
          {summary}
        </p>
        <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">
          Last updated: {LAST_UPDATED} <span aria-hidden="true">·</span> {appConfig.brandName}
        </p>
      </header>

      <article className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs space-y-7 text-sm leading-relaxed text-gray-700 dark:text-gray-300">
        {children}

        <nav
          aria-label="Legal and support pages"
          className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-gray-200 dark:border-gray-700 pt-6 text-xs font-medium"
        >
          {LEGAL_NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              aria-current={activePath === item.to ? "page" : undefined}
              className={`rounded-md px-1 -mx-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                activePath === item.to
                  ? "text-emerald-700 dark:text-emerald-400 underline underline-offset-4"
                  : "text-gray-600 dark:text-gray-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:underline"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </article>
    </div>
  );
}
