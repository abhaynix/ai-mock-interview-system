import { AlertCircle, Inbox } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

export function LoadingState({ label = "Loading…", className }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-6 py-14 text-center",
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
        "flex flex-col items-center justify-center gap-3 px-6 py-14 text-center",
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

/* Skeletons mirror the final layout so content swaps in without a jump. */
function SkeletonShell({ label, className, children }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function SkeletonRows({ rows = 4, label = "Loading…", className }) {
  return (
    <SkeletonShell label={label} className={cn("divide-y divide-border", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-40 max-w-full" />
            <Skeleton className="h-3 w-56 max-w-full" />
          </div>
          <Skeleton className="h-7 w-24 rounded-full" />
        </div>
      ))}
    </SkeletonShell>
  );
}

export function ListCardSkeleton({ rows = 5, label = "Loading…" }) {
  return (
    <Card>
      <CardContent className="p-0">
        <SkeletonRows rows={rows} label={label} />
      </CardContent>
    </Card>
  );
}

export function DashboardSkeleton({ label = "Loading your dashboard…" }) {
  return (
    <SkeletonShell label={label} className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Card key={i}>
            <CardHeader className="pb-1">
              <Skeleton className="h-3.5 w-28" />
            </CardHeader>
            <CardContent className="space-y-2">
              <Skeleton className="h-8 w-20" />
              <Skeleton className="h-3 w-36 max-w-full" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader className="border-b border-border">
          <Skeleton className="h-4 w-36" />
        </CardHeader>
        <CardContent className="p-0">
          <SkeletonRows rows={3} label="" />
        </CardContent>
      </Card>
    </SkeletonShell>
  );
}

export function ReportSkeleton({ label = "Loading interview report…" }) {
  return (
    <SkeletonShell label={label} className="space-y-6">
      <div className="space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-8 w-64 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Card key={i}>
            <CardContent className="space-y-2 p-6">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-9 w-16" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardContent className="p-0">
          <SkeletonRows rows={4} label="" />
        </CardContent>
      </Card>
    </SkeletonShell>
  );
}
