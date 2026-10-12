import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const itemVariants = cva(
  'group/item flex items-center gap-3 rounded-lg border border-transparent text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40',
  {
    variants: {
      variant: { default: 'bg-transparent', outline: 'border-border', muted: 'bg-muted/50' },
      size: { default: 'p-3', sm: 'px-3 py-2.5' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

export function ItemGroup({ className, ...props }) {
  return <div role="list" className={cn('flex flex-col', className)} {...props} />
}
export function Item({ className, variant, size, asChild = false, ...props }) {
  const Comp = asChild ? Slot : 'div'
  return <Comp className={cn(itemVariants({ variant, size }), 'hover:bg-muted/60', className)} {...props} />
}
export function ItemMedia({ className, ...props }) {
  return <div className={cn('flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted text-accent-foreground [&_svg]:size-4', className)} {...props} />
}
export function ItemContent({ className, ...props }) {
  return <div className={cn('flex min-w-0 flex-1 flex-col gap-0.5', className)} {...props} />
}
export function ItemTitle({ className, ...props }) {
  return <div className={cn('text-sm font-medium leading-snug', className)} {...props} />
}
export function ItemDescription({ className, ...props }) {
  return <p className={cn('text-[13px] leading-snug text-muted-foreground', className)} {...props} />
}
export function ItemActions({ className, ...props }) {
  return <div className={cn('flex items-center gap-2 text-muted-foreground', className)} {...props} />
}
