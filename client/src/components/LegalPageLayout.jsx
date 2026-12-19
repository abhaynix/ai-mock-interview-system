import { useEffect } from "react";
import { Link } from "react-router-dom";
import { appConfig } from "../config";
import { PageHeader } from "@/components/shared/PageHeader";
import { Separator } from "@/components/ui/separator";

const LEGAL_NAV = [
  { to: "/privacy-policy", label: "Privacy Policy" },
  { to: "/terms-of-service", label: "Terms of Service" },
  { to: "/refund-policy", label: "Refund Policy" },
  { to: "/connect", label: "Connect" },
];

// Pages without their own date fall back to this shared label.
export const LAST_UPDATED = "December 2026";

// "2026-12-19" -> "19 December 2026". Pinned to UTC so the day never shifts by time zone.
function formatLegalDate(isoDate) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export function LegalSection({ number, heading, children }) {
  return (
    <section className="space-y-2.5">
      <h2 className="font-montserrat text-base font-semibold text-foreground">
        {number}. {heading}
      </h2>
      <div className="space-y-2.5 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

export default function LegalPageLayout({ kicker, title, summary, activePath, lastUpdated, children }) {
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [activePath]);

  return (
    <div className="wrap wrap-narrow py-10 space-y-6">
      <PageHeader
        kicker={kicker}
        title={title}
        description={
          <>
            <span>{summary}</span>
            <span className="mt-3 block font-mono text-xs text-muted-foreground">
              Last updated:{" "}
              {lastUpdated ? (
                <time dateTime={lastUpdated}>{formatLegalDate(lastUpdated)}</time>
              ) : (
                LAST_UPDATED
              )}{" "}
              · {appConfig.brandName}
            </span>
          </>
        }
      />

      <article className="border border-border bg-card p-6 sm:p-8 space-y-7 text-sm leading-relaxed text-foreground">
        {children}

        <Separator />

        <nav
          aria-label="Legal and support pages"
          className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-semibold"
        >
          {LEGAL_NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              aria-current={activePath === item.to ? "page" : undefined}
              className={`transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                activePath === item.to
                  ? "text-link underline underline-offset-4"
                  : "text-muted-foreground hover:text-foreground"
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
