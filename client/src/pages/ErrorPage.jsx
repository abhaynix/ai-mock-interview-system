import {
  ArrowLeft,
  FileQuestion,
  House,
  LifeBuoy,
  RotateCw,
  ServerCrash,
  ShieldAlert,
  WifiOff,
} from "lucide-react";
import { Link, useInRouterContext, useNavigate } from "react-router-dom";
import { GrainBackground } from "@/components/backdrop";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const VARIANTS = {
  404: {
    icon: FileQuestion,
    label: "Error 404",
    title: "This page isn't part of your interview",
    description:
      "The link may be mistyped or the page may have moved. Head back home to start or continue a practice session.",
  },
  403: {
    icon: ShieldAlert,
    label: "Error 403",
    title: "You don't have access to this page",
    description:
      "This area is limited to other accounts. Sign in with the right account, or go back to your dashboard.",
  },
  500: {
    icon: ServerCrash,
    label: "Error 500",
    title: "Something went wrong on our side",
    description:
      "We hit an unexpected problem. Your saved interviews and credits are safe. Try again in a moment.",
  },
  offline: {
    icon: WifiOff,
    label: "Offline",
    title: "You appear to be offline",
    description:
      "Check your internet connection and try again. Your answers in progress are not sent until you are back online.",
  },
};

const actionClass = "min-h-11 w-full sm:w-auto";

function HomeButton({ primary, inRouter, onHome }) {
  const variant = primary ? "default" : "outline";
  return (
    <Button
      variant={variant}
      className={actionClass}
      onClick={onHome}
      render={inRouter ? <Link to="/" /> : <a href="/" />}
    >
      <House data-icon="inline-start" aria-hidden="true" />
      Go to Home
    </Button>
  );
}

function BackButton({ inRouter }) {
  return inRouter ? (
    <RouterBackButton />
  ) : (
    <Button variant="outline" className={actionClass} onClick={() => window.history.back()}>
      <ArrowLeft data-icon="inline-start" aria-hidden="true" />
      Go Back
    </Button>
  );
}

function RouterBackButton() {
  const navigate = useNavigate();
  return (
    <Button variant="outline" className={actionClass} onClick={() => navigate(-1)}>
      <ArrowLeft data-icon="inline-start" aria-hidden="true" />
      Go Back
    </Button>
  );
}

/**
 * Reusable full-page error layout. Works inside and outside the router (the top-level
 * ErrorBoundary renders it above <BrowserRouter>), falling back to plain links.
 */
export default function ErrorPage({
  code = "404",
  title,
  description,
  onRetry,
  onHome,
  showHome = true,
  showBack = true,
  details,
  fullScreen = false,
  className,
}) {
  const inRouter = useInRouterContext();
  const variant = VARIANTS[code] ?? VARIANTS[500];
  const Icon = variant.icon;
  const isNumeric = /^\d+$/.test(String(code));

  return (
    <div
      className={cn(
        "relative flex flex-1 items-center justify-center px-4 py-16 sm:px-6",
        fullScreen && "min-h-screen bg-background text-foreground",
        className,
      )}
    >
      <GrainBackground fixed />
      <section
        role="alert"
        aria-labelledby="error-page-title"
        className="glass-surface relative z-10 w-full max-w-lg rounded-[var(--radius-lg)] border border-border p-6 text-center shadow-[var(--shadow-lg)] animate-in fade-in-0 slide-in-from-bottom-2 duration-300 motion-reduce:animate-none sm:p-10"
      >
        <div className="mx-auto flex size-12 items-center justify-center rounded-[var(--radius-md)] border border-border bg-[var(--surface-grouped)] text-primary">
          <Icon className="size-6" strokeWidth={1.75} aria-hidden="true" />
        </div>
        <p className="mt-5 text-xs font-medium text-primary">
          {variant.label}
        </p>
        {isNumeric && (
          <p
            aria-hidden="true"
            className="mt-2 font-heading text-6xl font-bold tracking-[-0.03em] tabular-nums text-foreground sm:text-7xl"
          >
            {code}
          </p>
        )}
        <h1
          id="error-page-title"
          className="mt-3 font-heading text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl"
        >
          {title ?? variant.title}
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
          {description ?? variant.description}
        </p>
        {details && (
          <pre className="mx-auto mt-4 max-w-full overflow-x-auto rounded-[var(--radius-sm)] border border-border bg-[var(--surface-grouped)] p-3 text-left font-mono text-xs break-words whitespace-pre-wrap text-muted-foreground">
            {details}
          </pre>
        )}

        <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          {onRetry && (
            <Button className={actionClass} onClick={onRetry}>
              <RotateCw data-icon="inline-start" aria-hidden="true" />
              Try Again
            </Button>
          )}
          {showHome && <HomeButton primary={!onRetry} inRouter={inRouter} onHome={onHome} />}
          {showBack && <BackButton inRouter={inRouter} />}
        </div>

        <p className="mt-6 text-xs text-muted-foreground sm:text-sm">
          Still stuck?{" "}
          <a
            href="/connect"
            className="inline-flex min-h-11 items-center gap-1 text-link underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0"
          >
            <LifeBuoy className="size-3.5" aria-hidden="true" />
            Connect / Report an issue
          </a>
        </p>
      </section>
    </div>
  );
}
