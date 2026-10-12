import * as React from 'react'
import * as RechartsPrimitive from 'recharts'
import { cn } from '@/lib/utils'

/**
 * shadcn-style chart wrapper for Recharts 2.x.
 * `config` maps a series key to { label, color }. Colours are exposed as --color-<key>
 * so charts never hard-code hex values and follow the light/dark theme.
 */
const ChartContext = React.createContext({ config: {} })
export const useChart = () => React.useContext(ChartContext)

export const ChartContainer = React.forwardRef(({ className, children, config = {}, ...props }, ref) => {
  const style = Object.fromEntries(
    Object.entries(config).filter(([, v]) => v.color).map(([k, v]) => [`--color-${k}`, v.color]),
  )
  return (
    <ChartContext.Provider value={{ config }}>
      <div
        ref={ref}
        style={style}
        className={cn(
          'w-full text-xs [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-layer]:outline-none [&_.recharts-surface]:outline-none [&_.recharts-sector]:outline-none',
          className,
        )}
        {...props}
      >
        <RechartsPrimitive.ResponsiveContainer width="100%" height="100%" minWidth={0}>
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  )
})
ChartContainer.displayName = 'ChartContainer'

/** Themed tooltip shell; each chart supplies its own rows. */
export function ChartTooltipFrame({ title, children, className }) {
  return (
    <div className={cn('min-w-36 max-w-64 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg', className)}>
      {title && <div className="mb-1 font-medium leading-snug">{title}</div>}
      <div className="grid gap-1">{children}</div>
    </div>
  )
}

export function TooltipRow({ color, label, value }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        {color && <span className="size-2 rounded-[2px]" style={{ background: color }} />}
        {label}
      </span>
      <span className="tnum font-medium text-foreground">{value}</span>
    </div>
  )
}

/** Shared axis/grid props so every chart reads the same in both themes. */
export const axisProps = {
  tickLine: false,
  axisLine: false,
  tick: { fill: 'var(--muted-foreground)', fontSize: 12 },
}
export const gridProps = { stroke: 'var(--border)', strokeDasharray: '3 4', strokeOpacity: 0.8 }
export const softCursor = { fill: 'color-mix(in oklab, var(--foreground) 7%, transparent)' }
