import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowUpRight, Globe2, PackageSearch, ShoppingBag, TrendingUp } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import MovingGrid from '@/components/ui/hyper-grid'
import { CountUp, ErrorState, Sparkline } from '@/components/common'
import { useMonthly, useSummary } from '@/lib/queries'
import { useDataset } from '@/lib/dataset'
import { money, moneyShort, monthLabel, number, pct } from '@/lib/format'
import { cn } from '@/lib/utils'

function Ring({ value }) {
  const share = Math.max(0, Math.min(100, Number(value || 0))) / 100
  return (
    <div className="relative size-24 shrink-0">
      <svg viewBox="0 0 64 64" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="32" cy="32" r="26" fill="none" stroke="var(--border)" strokeWidth="7" />
        <circle
          cx="32" cy="32" r="26" fill="none" stroke="var(--chart-1)" strokeWidth="7" strokeLinecap="round"
          pathLength="1" className="draw" style={{ '--len': share, strokeDasharray: `${share} 1` }}
        />
      </svg>
      <div className="tnum absolute inset-0 flex items-center justify-center text-lg font-semibold">{pct(value)}</div>
    </div>
  )
}

function LinkTile({ to, className, children, label }) {
  return (
    <Card spotlight className={cn('group relative flex flex-col p-5 transition-colors hover:border-primary/50', className)}>
      <Link to={to} className="absolute inset-0 z-10 rounded-xl" aria-label={label} />
      <ArrowUpRight className="absolute right-4 top-4 size-4 text-muted-foreground transition-colors group-hover:text-primary" aria-hidden="true" />
      {children}
    </Card>
  )
}

export default function Overview() {
  const summary = useSummary()
  const monthly = useMonthly()
  const { partialMonths } = useDataset()

  const s = summary.data
  const months = monthly.data || []
  const revenuePerUnit = s && s.total_units_sold ? s.total_revenue / s.total_units_sold : null
  const range = months.length ? `${monthLabel(months[0].month)} to ${monthLabel(months[months.length - 1].month)}` : ''
  const loading = summary.isLoading

  // The grid sits behind the page (fixed, under all content), so the pointer never reaches it
  // directly. Forward window mouse moves to it so its spotlight, tilt and drift still react.
  const bgRef = useRef(null)
  useEffect(() => {
    const forward = (e) => {
      // Our own synthetic event bubbles back up to window; ignore it or this recurses forever.
      if (!e.isTrusted) return
      bgRef.current?.firstElementChild?.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, clientX: e.clientX, clientY: e.clientY }),
      )
    }
    window.addEventListener('mousemove', forward, { passive: true })
    return () => window.removeEventListener('mousemove', forward)
  }, [])

  return (
    <>
      {/* Motion background: fixed behind the whole viewport; the empty child replaces its default hero text. */}
      <div ref={bgRef} aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10">
        <MovingGrid><></></MovingGrid>
      </div>

      {/* Full-height column: heading fills the top half, the six tiles sit in the bottom half. */}
      <div className="flex min-h-[calc(100vh-3.5rem-3rem)] flex-col gap-6 lg:min-h-[calc(100vh-3.5rem-4rem)]">
        <div className="flex flex-1 items-center justify-center text-center">
          <motion.h1
            initial={{ y: 40, opacity: 0, filter: 'blur(10px)' }}
            animate={{ y: 0, opacity: 1, filter: 'blur(0px)' }}
            transition={{ type: 'spring', stiffness: 100, damping: 15, delay: 0.3 }}
            className="bg-gradient-to-b from-neutral-900 via-neutral-700 to-neutral-500 bg-clip-text pb-2 text-balance text-6xl font-extrabold leading-[0.95] tracking-tighter text-transparent md:text-8xl 2xl:text-9xl dark:from-white dark:via-neutral-200 dark:to-neutral-600"
          >
            Retail Sales Analytics.
          </motion.h1>
        </div>

        <div className="flex items-end">
          <div className="grid w-full gap-4 lg:grid-cols-12">
            {summary.error && <ErrorState className="lg:col-span-12" error={summary.error} onRetry={() => summary.refetch()} />}

            {/* KPI bento */}
            <LinkTile to="/analytics" label="Open sales analytics" className="lg:col-span-6">
              <div className="text-[13px] text-muted-foreground">Total revenue</div>
              {loading ? <Skeleton className="mt-2 h-10 w-56" /> : (
                <div className="tnum mt-1 text-4xl font-semibold tracking-tight"><CountUp value={s?.total_revenue} format={money} duration={1200} /></div>
              )}
              <div className="mt-1 text-[13px] text-muted-foreground">{range ? `${months.length} months, ${range}` : ' '}</div>
              <div className="mt-auto pt-4">
                {monthly.isLoading ? <Skeleton className="h-12 w-full" /> : <Sparkline values={months.filter((m) => !partialMonths[m.month]).map((m) => m.revenue)} />}
                <div className="mt-1 text-xs text-muted-foreground">Monthly revenue, full months only.</div>
              </div>
            </LinkTile>

            <LinkTile to="/products" label="Open product explorer" className="lg:col-span-3">
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground"><ShoppingBag className="size-4" /> Units sold</div>
              {loading ? <Skeleton className="mt-3 h-9 w-36" /> : (
                <div className="tnum mt-2 text-3xl font-semibold tracking-tight"><CountUp value={s?.total_units_sold} duration={1200} /></div>
              )}
              <div className="mt-1.5 text-[13px] text-muted-foreground">{revenuePerUnit != null ? `${money(revenuePerUnit)} revenue per unit` : ' '}</div>
            </LinkTile>

            <Card className="flex flex-col justify-between p-5 lg:col-span-3">
              <div>
                <div className="text-[13px] text-muted-foreground">Products analysed</div>
                {loading ? <Skeleton className="mt-2 h-9 w-24" /> : <div className="tnum mt-1 text-3xl font-semibold tracking-tight"><CountUp value={s?.product_count} /></div>}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 border-t pt-3">
                <div>
                  <div className="text-[13px] text-muted-foreground">Countries</div>
                  <div className="tnum text-xl font-semibold">{s ? number(s.country_count) : '—'}</div>
                </div>
                <div>
                  <div className="text-[13px] text-muted-foreground">Months</div>
                  <div className="tnum text-xl font-semibold">{s ? number(s.month_count) : '—'}</div>
                </div>
              </div>
            </Card>

            <LinkTile to="/geography" label="Open geographic insights" className="lg:col-span-4">
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground"><Globe2 className="size-4" /> Leading market</div>
              {loading ? <Skeleton className="mt-3 h-24 w-full" /> : (
                <div className="mt-3 flex items-center gap-4">
                  <Ring value={s?.top_country?.share_pct} />
                  <div className="min-w-0">
                    <div className="truncate text-xl font-semibold tracking-tight">{s?.top_country?.country}</div>
                    <div className="tnum text-[13px] text-muted-foreground">{moneyShort(s?.top_country?.revenue)} of total revenue</div>
                  </div>
                </div>
              )}
            </LinkTile>

            <LinkTile to="/products" label="Open product explorer" className="lg:col-span-4">
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground"><TrendingUp className="size-4" /> Top product by revenue</div>
              {loading ? <Skeleton className="mt-3 h-20 w-full" /> : (
                <>
                  <div className="mt-3 line-clamp-2 text-lg font-semibold leading-snug tracking-tight">{s?.top_product_by_revenue?.product}</div>
                  <div className="tnum mt-1 text-2xl font-semibold text-primary">{money(s?.top_product_by_revenue?.revenue)}</div>
                  <div className="mt-1 text-[13px] text-muted-foreground">Stock code {s?.top_product_by_revenue?.stock_code}</div>
                </>
              )}
            </LinkTile>

            <LinkTile to="/products" label="Open product explorer" className="lg:col-span-4">
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground"><PackageSearch className="size-4" /> Top product by units</div>
              {loading ? <Skeleton className="mt-3 h-20 w-full" /> : (
                <>
                  <div className="mt-3 line-clamp-2 text-lg font-semibold leading-snug tracking-tight">{s?.top_product_by_quantity?.product}</div>
                  <div className="tnum mt-1 text-2xl font-semibold text-primary">{number(s?.top_product_by_quantity?.units_sold)} units</div>
                  <div className="mt-1 text-[13px] text-muted-foreground">Stock code {s?.top_product_by_quantity?.stock_code}</div>
                </>
              )}
            </LinkTile>
          </div>
        </div>
      </div>
    </>
  )
}