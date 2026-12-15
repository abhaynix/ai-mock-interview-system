import { cn } from "@/lib/utils";

/**
 * Consistent Masterji page header with tracked uppercase kicker,
 * Montserrat heading, optional subtitle, and right-aligned actions.
 */
export function PageHeader({ kicker, title, description, actions, className }) {
  return (
    <header
      className={cn(
        "flex flex-col gap-4 border border-border bg-card p-6 sm:flex-row sm:items-end sm:justify-between sm:p-8",
        className,
      )}
    >
      <div className="min-w-0 space-y-2">
        {kicker && (
          <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.16em] text-primary uppercase">
            {kicker}
          </p>
        )}
        <h1 className="font-montserrat text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {title}
        </h1>
        {description && (
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>
      )}
    </header>
  );
}
