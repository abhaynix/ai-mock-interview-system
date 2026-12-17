import {
  TabsIndicator,
  TabsList as TabsListPrimitive,
  TabsPanel,
  Tabs as TabsPrimitive,
  TabsTab,
} from '@ui-sdk/react/tabs'
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils'

function Tabs({
  className,
  orientation = 'horizontal',
  ...props
}) {
  return (
    <TabsPrimitive
      orientation={orientation}
      className={cn(
        'group/tabs flex gap-2 data-[orientation=horizontal]:flex-col',
        className,
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  'group/tabs-list relative inline-flex w-fit items-center justify-center text-muted-foreground group-data-[orientation=horizontal]/tabs:h-10 group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col',
  {
    variants: {
      variant: {
        default: 'rounded-[var(--radius-sm)] bg-[var(--surface-grouped)] p-1',
        line: 'gap-1 bg-transparent',
        // Text tabs with a line under the active one: no box, normal case, wide gaps. For
        // nested tabs or a page that wants a lighter look.
        underline:
          'w-full justify-start gap-6 overflow-x-auto border-b border-border bg-transparent group-data-[orientation=horizontal]/tabs:h-11',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

// The selected tab's box or line, drawn once for the list so it slides from tab to tab
// using GPU-composited transform and opacity only.
const tabsIndicatorVariants = cva(
  'pointer-events-none absolute top-0 left-0 h-(--active-tab-height) w-(--active-tab-width) translate-x-(--active-tab-left) translate-y-(--active-tab-top) transition-[transform,opacity] duration-220 ease-[var(--motion-ease)] motion-reduce:transition-none',
  {
    variants: {
      variant: {
        default:
          'rounded-[calc(var(--radius-sm)-4px)] bg-[var(--surface-elevated)] shadow-[var(--shadow-sm)] ring-1 ring-border/60',
        // A line under the tab (to its right in a vertical list), like the old ::after.
        line: 'bg-foreground group-data-[orientation=horizontal]/tabs:translate-y-[calc(var(--active-tab-top)+var(--active-tab-height)+3px)] group-data-[orientation=horizontal]/tabs:h-0.5 group-data-[orientation=vertical]/tabs:translate-x-[calc(var(--active-tab-left)+var(--active-tab-width)+2px)] group-data-[orientation=vertical]/tabs:w-0.5',
        underline:
          'translate-y-[calc(var(--active-tab-top)+var(--active-tab-height)-1px)] h-0.5 bg-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

function TabsList({
  className,
  variant = 'default',
  children,
  ...props
}) {
  return (
    <TabsListPrimitive
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    >
      <TabsIndicator className={tabsIndicatorVariants({ variant })} />
      {children}
    </TabsListPrimitive>
  )
}

function TabsTrigger({
  className,
  ...props
}) {
  return (
    <TabsTab
      className={cn(
        "relative z-1 inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-2 rounded-[calc(var(--radius-sm)-4px)] border border-transparent px-3.5 py-1.5 text-[13px] font-medium tracking-normal whitespace-nowrap text-muted-foreground transition-colors group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start group-data-[orientation=vertical]/tabs:px-4 group-data-[orientation=vertical]/tabs:py-2 not-data-selected:hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        'group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-selected:bg-transparent dark:group-data-[variant=line]/tabs-list:data-selected:border-transparent dark:group-data-[variant=line]/tabs-list:data-selected:bg-transparent',
        'data-selected:text-foreground dark:data-selected:text-foreground',
        'group-data-[variant=underline]/tabs-list:h-full group-data-[variant=underline]/tabs-list:flex-none group-data-[variant=underline]/tabs-list:border-0 group-data-[variant=underline]/tabs-list:px-0 group-data-[variant=underline]/tabs-list:font-montserrat group-data-[variant=underline]/tabs-list:text-sm group-data-[variant=underline]/tabs-list:font-medium group-data-[variant=underline]/tabs-list:normal-case group-data-[variant=underline]/tabs-list:tracking-normal group-data-[variant=underline]/tabs-list:data-selected:bg-transparent dark:group-data-[variant=underline]/tabs-list:data-selected:bg-transparent',
        className,
      )}
      {...props}
    />
  )
}

function TabsContent({
  className,
  ...props
}) {
  return (
    <TabsPanel
      className={cn('flex-1 text-sm outline-none', className)}
      {...props}
    />
  )
}

export { Tabs, TabsContent, TabsList, TabsTrigger, tabsListVariants }
