import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, ChevronRight, Copy, Inbox, RefreshCw } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { number } from '@/lib/format'

export function PageHeader({ title, description, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function ErrorState({ error, onRetry, className }) {
  return (
    <div role="alert" className={cn('flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm', className)}>
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-foreground">Could not load this data</p>
        <p className="mt-0.5 break-words text-muted-foreground">{error?.message || 'An unexpected error occurred.'}</p>
        {onRetry && (
          <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
            <RefreshCw className="size-3.5" /> Try again
          </Button>
        )}
      </div>
    </div>
  )
}

export function EmptyState({ title = 'Nothing to show', detail, icon: Icon = Inbox, className }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center', className)}>
      <Icon className="mb-1 size-6 text-muted-foreground" />
      <p className="text-sm font-medium">{title}</p>
      {detail && <p className="max-w-sm text-[13px] text-muted-foreground">{detail}</p>}
    </div>
  )
}

/** Shows a skeleton while loading, an error with retry, or the children. */
export function Async({ query, skeleton, children, className }) {
  if (query.isLoading) return skeleton ?? <Skeleton className={cn('h-48 w-full', className)} />
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  return children
}

export function Segmented({ value, onChange, options, label, className }) {
  return (
    <div role="group" aria-label={label} className={cn('inline-flex h-9 items-center rounded-lg border bg-input p-0.5', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-full rounded-md px-3 text-[13px] font-medium transition-colors',
            value === o.value ? 'border bg-card text-foreground shadow-sm' : 'border border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** KPI tile: label, one big value, one supporting line. Optionally a link. */
export function StatTile({ label, value, sub, icon: Icon, loading, className, children }) {
  return (
    <Card className={cn('flex flex-col p-5', className)}>
      <div className="flex items-center justify-between gap-2 text-[13px] text-muted-foreground">
        <span>{label}</span>
        {Icon && <Icon className="size-4" />}
      </div>
      {loading ? (
        <Skeleton className="mt-3 h-9 w-36" />
      ) : (
        <div className="tnum mt-2 text-3xl font-semibold tracking-tight">{value ?? '—'}</div>
      )}
      {sub && (loading ? <Skeleton className="mt-2 h-4 w-44" /> : <div className="mt-1.5 text-[13px] text-muted-foreground">{sub}</div>)}
      {children}
    </Card>
  )
}

export function CountUp({ value, format = number, duration = 900 }) {
  const [shown, setShown] = useState(0)
  const last = useRef(0)
  useEffect(() => {
    const target = Number(value)
    if (value == null || Number.isNaN(target)) return undefined
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce || typeof requestAnimationFrame !== 'function') { last.current = target; setShown(target); return undefined }
    const from = last.current
    let raf
    let start
    const step = (t) => {
      start ??= t
      const p = Math.min(1, (t - start) / duration)
      const eased = 1 - (1 - p) ** 3
      const v = from + (target - from) * eased
      last.current = v
      setShown(v)
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value, duration])
  if (value == null) return '—'
  return format(shown)
}

/** Small area sparkline; the line draws itself once on mount. */
export function Sparkline({ values = [], className }) {
  const nums = values.map(Number).filter((v) => Number.isFinite(v))
  if (nums.length < 2) return null
  const w = 100, h = 36, pad = 3
  const min = Math.min(...nums), max = Math.max(...nums)
  const span = max - min || 1
  const pts = nums.map((v, i) => [(i / (nums.length - 1)) * w, h - pad - ((v - min) / span) * (h - pad * 2)])
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={cn('reveal-x block h-12 w-full', className)} aria-hidden="true">
      <defs>
        <linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${w} ${h} L0 ${h} Z`} fill="url(#spark-fill)" />
      <path d={line} fill="none" stroke="var(--chart-1)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function CopyButton({ text, label = 'Copy', className }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(text) } catch {
      const el = document.createElement('textarea')
      el.value = text
      document.body.appendChild(el)
      el.select()
      try { document.execCommand('copy') } catch { /* ignore */ }
      el.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <Button type="button" variant="ghost" size="sm" className={cn('h-7 gap-1.5 px-2', className)} onClick={copy} aria-label={label}>
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      {copied ? 'Copied' : label}
    </Button>
  )
}

export function Chevron({ className }) {
  return <ChevronRight className={cn('size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5', className)} />
}

/** Maps backend result state to a label and badge variant. */
export function resultStatus(health, isError) {
  if (isError) return { key: 'offline', label: 'Backend offline', variant: 'destructive' }
  const state = health?.results?.state
  if (state === 'verified') return { key: 'verified', label: 'Verified', variant: 'success' }
  if (state === 'running') return { key: 'running', label: 'Running', variant: 'info' }
  if (state === 'stale') return { key: 'stale', label: 'Needs verification', variant: 'warning' }
  if (state === 'missing') return { key: 'missing', label: 'Results incomplete', variant: 'warning' }
  return { key: 'checking', label: 'Checking', variant: 'secondary' }
}
