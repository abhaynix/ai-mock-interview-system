import { AlertCircle, Inbox } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

export function LoadingState({ label = "Loading…", className }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-[var(--radius-md)] border border-border bg-[var(--surface-elevated)] px-6 py-14 text-center shadow-[var(--shadow-sm)]",
        className,
      )}
    >
      <Spinner className="size-5 text-primary" />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

export function ErrorState({ title = "Something went wrong", message, action, className }) {
  return (
    <Alert variant="destructive" className={cn("bg-card p-6", className)}>
      <AlertCircle className="size-4" aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="mt-1 space-y-4">
        <p>{message}</p>
        {action && <div>{action}</div>}
      </AlertDescription>
    </Alert>
  );
}

export function EmptyState({ icon = Inbox, title, description, action, className }) {
  const IconComponent = icon;
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-[var(--radius-md)] border border-border bg-[var(--surface-elevated)] px-6 py-14 text-center shadow-[var(--shadow-sm)]",
        className,
      )}
    >
      <div className="flex size-10 items-center justify-center rounded-[var(--radius-sm)] border border-border bg-[var(--surface-grouped)] text-muted-foreground">
        <IconComponent className="size-5" aria-hidden="true" />
      </div>
      <div className="space-y-1">
        <h2 className="font-heading text-base font-semibold tracking-[-0.01em] text-foreground">{title}</h2>
        {description && (
          <p className="max-w-md text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
