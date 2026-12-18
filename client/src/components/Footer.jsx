import { memo } from "react";
import { Link } from "react-router-dom";
import { Terminal } from "lucide-react";
import { BsGithub } from "react-icons/bs";
import { appConfig } from "../config";

const productLinks = [
  { label: "Dashboard", to: "/dashboard" },
  { label: "Interview", to: "/interview" },
  { label: "History", to: "/history" },
  { label: "Referrals", to: "/referrals" },
];

const companyLinks = [
  { label: "Connect", to: "/connect" },
  { label: "Privacy policy", to: "/privacy-policy" },
  { label: "Terms of service", to: "/terms-of-service" },
  { label: "Refund policy", to: "/refund-policy" },
];

const currentYear = new Date().getFullYear();

function FooterColumn({ title, links }) {
  return (
    <nav aria-label={title}>
      <h2 className="mb-4 text-[13px] font-medium text-muted-foreground">{title}</h2>
      <ul className="space-y-3">
        {links.map((link) => (
          <li key={link.to}>
            <Link
              to={link.to}
              className="link-draw text-[15px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Footer() {
  return (
    <footer className="relative z-10 border-t border-border bg-card" role="contentinfo">
      <div className="wrap py-12 md:py-16">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="space-y-4 md:col-span-6">
            <Link
              to="/"
              aria-label={`${appConfig.brandName}, back to home`}
              className="inline-flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] bg-foreground text-background">
                <Terminal className="size-4" aria-hidden="true" />
              </span>
              <span className="font-heading text-xl font-medium tracking-[-0.02em] text-foreground">
                {appConfig.brandName}
              </span>
            </Link>
            <p className="max-w-sm text-base leading-relaxed text-muted-foreground">
              Mock interviews built from your resume, answered by voice or text and scored on a
              five-part rubric.
            </p>
          </div>
          <div className="md:col-span-3">
            <FooterColumn title="Product" links={productLinks} />
          </div>
          <div className="md:col-span-3">
            <FooterColumn title="Company" links={companyLinks} />
          </div>
        </div>

        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6 text-[13px] text-muted-foreground">
          <p>&copy; {currentYear} {appConfig.brandName}</p>
          <a
            href="https://github.com/abhaynix/ai-mock-interview-system"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BsGithub className="size-4" aria-hidden="true" />
            <span className="link-draw">Source on GitHub</span>
          </a>
        </div>
      </div>
    </footer>
  );
}

export default memo(Footer);
