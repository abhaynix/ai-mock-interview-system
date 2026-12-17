import { Link } from "react-router-dom";
import { Mail, Terminal } from "lucide-react";
import { BsGithub } from "react-icons/bs";
import { appConfig } from "../config";
import { Separator } from "@/components/ui/separator";

const navLinks = [
  { label: "Home", href: "/" },
  { label: "Dashboard", href: "/dashboard" },
  { label: "Interview", href: "/interview" },
  { label: "History", href: "/history" },
];

const legalLinks = [
  { label: "Privacy Policy", to: "/privacy-policy" },
  { label: "Terms of Service", to: "/terms-of-service" },
  { label: "Refund Policy", to: "/refund-policy" },
  { label: "Connect", to: "/connect" },
];

const currentYear = new Date().getFullYear();

function Footer() {
  return (
    <footer className="relative z-10 border-t border-border bg-card" role="contentinfo">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 md:py-14">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-4 md:gap-12">
          <div className="space-y-3">
            <Link
              to="/"
              aria-label={`${appConfig.brandName} — Back to Home`}
              className="inline-flex items-center gap-2.5 text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] bg-foreground text-background shadow-[var(--shadow-sm)]">
                <Terminal className="size-4" aria-hidden="true" />
              </span>
              <span className="font-heading text-base font-semibold tracking-[-0.015em] text-foreground">
                {appConfig.brandName}
              </span>
            </Link>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Role-tailored AI mock interviews with voice capture, structured scoring, and PDF reports.
            </p>
          </div>

          <nav aria-label="Main navigation">
            <h3 className="mb-4 text-xs font-semibold tracking-widest text-foreground uppercase">
              Navigation
            </h3>
            <ul className="space-y-2.5">
              {navLinks.map((link) => (
                <li key={link.href}>
                  <Link
                    to={link.href}
                    className="text-sm text-muted-foreground transition-colors hover:text-link focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Legal">
            <h3 className="mb-4 text-xs font-semibold tracking-widest text-foreground uppercase">
              Legal
            </h3>
            <ul className="space-y-2.5">
              {legalLinks.map((link) => (
                <li key={link.to}>
                  <Link
                    to={link.to}
                    className="text-sm text-muted-foreground transition-colors hover:text-link focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div>
            <h3 className="mb-4 text-xs font-semibold tracking-widest text-foreground uppercase">
              Connect
            </h3>
            <div className="flex gap-2.5">
              <a
                href="https://github.com/abhaynix/ai-mock-interview-system"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub"
                className="flex size-10 items-center justify-center rounded-[var(--radius-sm)] border border-border bg-background text-muted-foreground transition-all hover:border-foreground/30 hover:text-foreground active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <BsGithub className="size-4" aria-hidden="true" />
              </a>
              <Link
                to="/connect"
                aria-label="Connect & Support"
                className="flex size-10 items-center justify-center rounded-[var(--radius-sm)] border border-border bg-background text-muted-foreground transition-all hover:border-foreground/30 hover:text-foreground active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Mail className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>

        <Separator className="my-8" />

        <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-muted-foreground">
          <p>&copy; {currentYear} {appConfig.brandName}. All rights reserved.</p>
          <p className="font-mono">Built for focused interview prep</p>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
