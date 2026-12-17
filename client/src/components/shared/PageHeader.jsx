import { cn } from "@/lib/utils";

/**
 * Consistent Masterji page header with tracked uppercase kicker,
 * Montserrat heading, optional subtitle, and right-aligned actions.
 */
export function PageHeader({ kicker, title, description, actions, className }) {
  return (
    <header
      className={cn(
        "flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0 space-y-1.5">
        {kicker && (
          <p className="text-xs font-medium tracking-normal text-primary">
            {kicker}
          </p>
        )}
        <h1 className="font-heading text-2xl font-semibold tracking-[-0.022em] text-foreground sm:text-3xl">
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
