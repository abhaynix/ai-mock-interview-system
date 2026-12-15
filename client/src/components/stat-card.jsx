import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

// The KPI card every dashboard uses, so the label,
// number and subtitle sizing stays the same everywhere. `truncate` + `min-w-0` keep long
// labels on one line instead of breaking the card's rhythm.
export function StatCard({
  title,
  value,
  subtitle,
  icon,
  to,
  destructive,
  badge
}) {
  const card = (
    <Card
      className={cn(
        'h-full',
        to && 'cursor-pointer transition-colors hover:bg-accent/50',
        destructive && 'border-destructive/50',
      )}
    >
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardTitle
          className={cn(
            'min-w-0 truncate text-xs font-semibold tracking-wide text-muted-foreground',
            destructive && 'text-destructive',
          )}
        >
          {title}
        </CardTitle>
        <span
          className={cn(
            'shrink-0 text-muted-foreground opacity-70 [&>svg]:size-4',
            destructive && 'text-destructive',
          )}
        >
          {icon}
        </span>
      </CardHeader>
      <CardContent>
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div
              className={cn(
                'truncate text-3xl font-bold',
                destructive && 'text-destructive',
              )}
              title={
                typeof value === 'string' || typeof value === 'number'
                  ? String(value)
                  : undefined
              }
            >
              {/* A plain number or text pops in digit by digit, and moves its changed digits when it updates. */}
              {typeof value === 'string' || typeof value === 'number' ? (
                value
              ) : (
                value
              )}
            </div>
            <div className="mt-1 truncate text-xs font-medium text-muted-foreground">
              {subtitle}
            </div>
          </div>
          {badge && (
            <div className="flex shrink-0 flex-col items-center justify-end">
              <div className="flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-500">
                {badge.icon}
                <span>{badge.value}</span>
              </div>
              <span className="mt-1 whitespace-nowrap text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">
                {badge.label}
              </span>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )

  if (to) {
    return (
      <a
        href={to}
        className="block outline-none ring-offset-background transition-transform active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        {card}
      </a>
    )
  }

  return card
}
