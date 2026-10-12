import * as React from 'react'
import { cn } from '@/lib/utils'

/** Pointer position feeds the .spot gradient; only used on tiles that are links. */
function trackPointer(event) {
  const r = event.currentTarget.getBoundingClientRect()
  event.currentTarget.style.setProperty('--mx', `${event.clientX - r.left}px`)
  event.currentTarget.style.setProperty('--my', `${event.clientY - r.top}px`)
}

export const Card = React.forwardRef(({ className, spotlight = false, onPointerMove, ...props }, ref) => (
  <div
    ref={ref}
    className={cn('rounded-xl border bg-card text-card-foreground', spotlight && 'spot', className)}
    onPointerMove={spotlight ? (e) => { trackPointer(e); onPointerMove?.(e) } : onPointerMove}
    {...props}
  />
))
Card.displayName = 'Card'

export function CardHeader({ className, ...props }) {
  return <div className={cn('flex items-start justify-between gap-3 px-5 pt-5', className)} {...props} />
}
export function CardTitle({ className, ...props }) {
  return <h2 className={cn('text-[15px] font-semibold leading-snug tracking-tight', className)} {...props} />
}
export function CardDescription({ className, ...props }) {
  return <p className={cn('mt-0.5 text-[13px] leading-snug text-muted-foreground', className)} {...props} />
}
export function CardContent({ className, ...props }) {
  return <div className={cn('px-5 pb-5 pt-4', className)} {...props} />
}
export function CardFooter({ className, ...props }) {
  return <div className={cn('flex items-center gap-3 border-t px-5 py-3 text-[13px] text-muted-foreground', className)} {...props} />
}
