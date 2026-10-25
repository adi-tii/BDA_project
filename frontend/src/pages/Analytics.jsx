import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart, ReferenceDot, Tooltip, XAxis, YAxis } from 'recharts'
import { ChevronRight, Download, Globe2, Package, PackageSearch, ShieldCheck, Workflow } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item'
import { Dropdown } from '@/components/ui/select'
import { ChartContainer, ChartTooltipFrame, TooltipRow, axisProps, gridProps, softCursor } from '@/components/ui/chart'
import { Skeleton } from '@/components/ui/skeleton'
import { Async, EmptyState, PageHeader, Segmented, StatTile } from '@/components/common'
import { api } from '@/lib/api'
import { useCountries, useMonthly, useSummary } from '@/lib/queries'
import { useDataset } from '@/lib/dataset'
import { exportCsv, money, moneyShort, monthLabel, monthShort, number, numberShort, pct, truncate } from '@/lib/format'

const RANGES = [
  { value: 'all', label: 'All months' },
  { value: '6', label: 'Last 6 months' },
  { value: '3', label: 'Last 3 months' },
]
const COUNTRY_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-4)', 'var(--chart-3)', 'var(--chart-5)']

function useTopProducts(metric) {
  const { id, ready } = useDataset()
  return useQuery({
    queryKey: ['products-top', metric, id],
    enabled: ready,
    queryFn: ({ signal }) => (metric === 'revenue' ? api.productsRevenue(10, '', signal) : api.productsQuantity(10, '', signal)),
    staleTime: 60_000,
  })
}

/** Splits the monthly series so a partial final month is drawn dashed instead of as a real collapse. */
function withPartialSplit(rows, partialMonths) {
  return rows.map((r, i) => {
    const partial = Boolean(partialMonths[r.month])
    const next = rows[i + 1]
    const nextPartial = next && partialMonths[next.month]
    return {
      ...r,
      partialNote: partialMonths[r.month],
      solid: partial ? null : r.revenue,
      dashed: partial || nextPartial ? r.revenue : null,
    }
  })
}

function RevenueTip({ active, payload }) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload
  return (
    <ChartTooltipFrame title={monthLabel(row.month)}>
      <TooltipRow color="var(--chart-1)" label="Revenue" value={money(row.revenue)} />
      {row.change_pct != null && <TooltipRow label="Change on previous month" value={`${row.change_pct > 0 ? '+' : ''}${row.change_pct.toFixed(1)}%`} />}
      {row.partialNote && <p className="mt-1 text-muted-foreground">{row.partialNote}</p>}
    </ChartTooltipFrame>
  )
}

function MovementTip({ active, payload }) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload
  return (
    <ChartTooltipFrame title={monthLabel(row.month)}>
      <TooltipRow label="Change" value={`${row.change_pct > 0 ? '+' : ''}${row.change_pct.toFixed(1)}%`} />
      <TooltipRow label="Revenue" value={money(row.revenue)} />
      {row.partialNote && <p className="mt-1 text-muted-foreground">{row.partialNote}. Not comparable with a full month.</p>}
    </ChartTooltipFrame>
  )
}

function ProductTick({ x, y, payload }) {
  return (
    <text x={x} y={y} dy={4} textAnchor="end" fill="var(--foreground)" fontSize={12}>
      <title>{payload.value}</title>
      {truncate(payload.value, 28)}
    </text>
  )
}

function ProductTip({ active, payload, metric }) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload
  return (
    <ChartTooltipFrame title={row.product}>
      <TooltipRow label="Rank" value={`#${row.rank}`} />
      <TooltipRow label={metric === 'revenue' ? 'Revenue' : 'Units sold'} value={metric === 'revenue' ? money(row.value) : number(row.value)} />
      <TooltipRow label="Share" value={pct(row.share_pct, 2)} />
    </ChartTooltipFrame>
  )
}

function RevenueCard({ months, loading, error, retry }) {
  const [range, setRange] = useState('all')
  const visible = useMemo(() => (range === 'all' ? months : months.slice(-Number(range))), [months, range])
  const { partialMonths, trendReliable } = useDataset()
  const rows = useMemo(() => withPartialSplit(visible, partialMonths), [visible, partialMonths])
  const peak = useMemo(() => (visible.length ? [...visible].sort((a, b) => b.revenue - a.revenue)[0] : null), [visible])
  return (
    <Card className="md:col-span-2 lg:col-span-3">
      <CardHeader>
        <div>
          <CardTitle>Revenue over time</CardTitle>
          <CardDescription>
            Monthly revenue from the MapReduce results.{rows.some((r) => r.partialNote) && ' Dashed segments are partial months and are not comparable with full months.'}{!trendReliable && ' In the synthetic benchmark the same seasonality repeats, so peaks and trends here are artifacts.'}
          </CardDescription>
        </div>
        <Dropdown value={range} onChange={setRange} options={RANGES} label="Time range" className="w-40" />
      </CardHeader>
      <CardContent>
        {loading ? <Skeleton className="h-72 w-full" /> : error ? <Async query={{ isLoading: false, error, refetch: retry }} /> : !rows.length ? (
          <EmptyState title="Monthly results unavailable" detail="The backend returned no monthly rows." />
        ) : (
          <ChartContainer config={{ revenue: { label: 'Revenue', color: 'var(--chart-1)' } }} className="h-72">
            <AreaChart data={rows} margin={{ top: 16, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="rev-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-revenue)" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="var(--color-revenue)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} {...gridProps} />
              <XAxis dataKey="month" tickFormatter={monthShort} interval="preserveStartEnd" minTickGap={24} {...axisProps} />
              <YAxis tickFormatter={moneyShort} width={54} {...axisProps} />
              <Tooltip content={<RevenueTip />} cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }} />
              <Area dataKey="solid" type="monotone" stroke="var(--color-revenue)" strokeWidth={2.5} fill="url(#rev-fill)" connectNulls={false} dot={false} activeDot={{ r: 5, stroke: 'var(--card)', strokeWidth: 2 }} isAnimationActive={false} />
              <Area dataKey="dashed" type="monotone" stroke="var(--color-revenue)" strokeWidth={2.5} strokeDasharray="6 5" fill="none" connectNulls={false} dot={false} activeDot={{ r: 5, stroke: 'var(--card)', strokeWidth: 2 }} isAnimationActive={false} />
              {peak && <ReferenceDot x={peak.month} y={peak.revenue} r={5} fill="var(--primary)" stroke="var(--card)" strokeWidth={2} label={{ value: `Peak ${moneyShort(peak.revenue)}`, position: 'top', fill: 'var(--foreground)', fontSize: 12 }} ifOverflow="extendDomain" />}
            </AreaChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  )
}

function MovementCard({ months, loading, error, retry }) {
  const { partialMonths } = useDataset()
  const rows = useMemo(
    () => withPartialSplit(months.slice(-12), partialMonths).filter((r) => r.change_pct != null),
    [months, partialMonths],
  )
  return (
    <Card className="md:col-span-2 lg:col-span-1">
      <CardHeader>
        <div>
          <CardTitle>Monthly movement</CardTitle>
          <CardDescription>Change on the previous month</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? <Skeleton className="h-72 w-full" /> : error ? <Async query={{ isLoading: false, error, refetch: retry }} /> : (
          <ChartContainer config={{}} className="h-72">
            <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }} barCategoryGap={5}>
              <defs>
                <pattern id="partial-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="6" height="6" fill="var(--muted)" />
                  <line x1="0" y1="0" x2="0" y2="6" stroke="var(--muted-foreground)" strokeWidth="2" />
                </pattern>
              </defs>
              <CartesianGrid horizontal={false} {...gridProps} />
              <XAxis type="number" domain={[-50, 50]} ticks={[-50, 0, 50]} allowDataOverflow tickFormatter={(v) => `${v > 0 ? '+' : ''}${v}%`} {...axisProps} />
              <YAxis type="category" dataKey="month" tickFormatter={monthShort} width={56} interval={0} {...axisProps} />
              <Tooltip content={<MovementTip />} cursor={softCursor} />
              <Bar dataKey="change_pct" radius={3} barSize={12} isAnimationActive={false}>
                {rows.map((r) => (
                  <Cell key={r.month} fill={r.partialNote ? 'url(#partial-hatch)' : r.change_pct >= 0 ? 'var(--chart-1)' : 'var(--chart-3)'} />
                ))}
              </Bar>
            </BarChart>
          </ChartContainer>
        )}
        {rows.some((r) => r.partialNote) && <p className="mt-2 text-xs text-muted-foreground">Hatched bar: partial month</p>}
      </CardContent>
    </Card>
  )
}

function ProductCard() {
  const [metric, setMetric] = useState('revenue')
  const query = useTopProducts(metric)
  const rows = (query.data || []).map((r) => ({ ...r, value: metric === 'revenue' ? r.revenue : r.units_sold }))
  return (
    <Card className="md:col-span-2">
      <CardHeader>
        <div>
          <CardTitle>Product performance</CardTitle>
          <CardDescription>Top 10 products. The best seller is highlighted.</CardDescription>
        </div>
        <Segmented value={metric} onChange={setMetric} label="Metric" options={[{ value: 'revenue', label: 'Revenue' }, { value: 'quantity', label: 'Quantity' }]} />
      </CardHeader>
      <CardContent>
        <Async query={query} skeleton={<Skeleton className="h-80 w-full" />}>
          {!rows.length ? <EmptyState title="No product results" /> : (
            <ChartContainer config={{}} className="h-80">
              <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 52, left: 0, bottom: 0 }} barCategoryGap={6}>
                <CartesianGrid horizontal={false} {...gridProps} />
                <XAxis type="number" tickFormatter={metric === 'revenue' ? moneyShort : numberShort} {...axisProps} />
                <YAxis type="category" dataKey="product" width={190} tick={<ProductTick />} tickLine={false} axisLine={false} interval={0} />
                <Tooltip content={<ProductTip metric={metric} />} cursor={softCursor} />
                <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={18} isAnimationActive={false}>
                  {rows.map((r, i) => <Cell key={r.product_raw} fill={i === 0 ? 'var(--primary)' : 'var(--chart-1)'} />)}
                  <LabelList dataKey="value" position="right" formatter={metric === 'revenue' ? moneyShort : numberShort} fill="var(--muted-foreground)" fontSize={12} />
                </Bar>
              </BarChart>
            </ChartContainer>
          )}
        </Async>
      </CardContent>
    </Card>
  )
}

function CountryCard() {
  const { data, isLoading, error, refetch } = useCountries()
  const slices = useMemo(() => {
    if (!data?.length) return []
    const top = data.slice(0, 5).map((c, i) => ({ name: c.country, value: c.revenue, share: c.share_pct, color: COUNTRY_COLORS[i] }))
    const rest = data.slice(5)
    if (rest.length) top.push({ name: `Other (${rest.length})`, value: rest.reduce((s, c) => s + c.revenue, 0), share: rest.reduce((s, c) => s + c.share_pct, 0), color: 'var(--muted-foreground)' })
    return top
  }, [data])
  return (
    <Card className="md:col-span-1">
      <CardHeader>
        <div>
          <CardTitle>Country contribution</CardTitle>
          <CardDescription>Share of recorded revenue</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <Async query={{ isLoading, error, refetch }} skeleton={<Skeleton className="h-72 w-full" />}>
          {!slices.length ? <EmptyState title="No country results" /> : (
            <>
              <div className="relative">
                <ChartContainer config={{}} className="h-44">
                  <PieChart>
                    <Tooltip content={({ active, payload }) => active && payload?.length ? (
                      <ChartTooltipFrame title={payload[0].payload.name}>
                        <TooltipRow label="Revenue" value={money(payload[0].payload.value)} />
                        <TooltipRow label="Share" value={pct(payload[0].payload.share, 2)} />
                      </ChartTooltipFrame>
                    ) : null} />
                    <Pie data={slices} dataKey="value" nameKey="name" innerRadius={52} outerRadius={78} paddingAngle={2} stroke="var(--card)" strokeWidth={2} isAnimationActive={false}>
                      {slices.map((s) => <Cell key={s.name} fill={s.color} />)}
                    </Pie>
                  </PieChart>
                </ChartContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="tnum text-xl font-semibold">{pct(slices[0].share)}</span>
                  <span className="text-xs text-muted-foreground">{truncate(slices[0].name, 16)}</span>
                </div>
              </div>
              <ul className="mt-3 grid gap-1.5 text-[13px]">
                {slices.map((s) => (
                  <li key={s.name} className="flex items-center gap-2">
                    <span className="size-2.5 shrink-0 rounded-[3px] border border-border" style={{ background: s.color }} />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <span className="tnum text-muted-foreground">{pct(s.share)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Async>
      </CardContent>
    </Card>
  )
}

function QuickActions({ months }) {
  const links = [
    { to: '/products', icon: PackageSearch, title: 'Explore products', text: 'Search and compare rankings' },
    { to: '/geography', icon: Globe2, title: 'Compare countries', text: 'Revenue share by market' },
    { to: '/pipeline', icon: Workflow, title: 'Inspect pipeline', text: 'Run state and logs' },
    { to: '/data', icon: ShieldCheck, title: 'Verify results', text: 'Checks and data quality' },
  ]
  return (
    <Card className="md:col-span-1">
      <CardHeader>
        <div>
          <CardTitle>Quick actions</CardTitle>
          <CardDescription>Continue with the same result sets</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="pt-2">
        <ItemGroup className="-mx-1.5">
          {links.map((l) => (
            <Item key={l.to} asChild size="sm">
              <Link to={l.to} className="group">
                <ItemMedia><l.icon /></ItemMedia>
                <ItemContent><ItemTitle>{l.title}</ItemTitle><ItemDescription>{l.text}</ItemDescription></ItemContent>
                <ItemActions><ChevronRight className="size-4" /></ItemActions>
              </Link>
            </Item>
          ))}
          <Item asChild size="sm">
            <button type="button" disabled={!months.length} onClick={() => exportCsv('monthly-revenue.csv', months)} className="w-full text-left disabled:opacity-50">
              <ItemMedia><Download /></ItemMedia>
              <ItemContent><ItemTitle>Export monthly data</ItemTitle><ItemDescription>Download as CSV</ItemDescription></ItemContent>
            </button>
          </Item>
        </ItemGroup>
      </CardContent>
    </Card>
  )
}

export default function Analytics() {
  const summary = useSummary()
  const monthly = useMonthly()
  const s = summary.data
  const months = monthly.data || []
  const perUnit = s?.total_units_sold ? s.total_revenue / s.total_units_sold : null

  return (
    <>
      <PageHeader title="Sales analytics" description="Revenue over time, product performance and market share, from the verified MapReduce results." />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Total revenue" icon={Package} loading={summary.isLoading} value={s ? money(s.total_revenue) : undefined} sub={s ? `Peak ${monthLabel(s.best_month.month)}, ${moneyShort(s.best_month.revenue)}` : undefined} />
        <StatTile label="Units sold" icon={Package} loading={summary.isLoading} value={s ? number(s.total_units_sold) : undefined} sub={perUnit != null ? `${money(perUnit)} revenue per unit` : undefined} />
        <StatTile label="Products analysed" icon={Package} loading={summary.isLoading} value={s ? number(s.product_count) : undefined} sub={s ? `Best seller: ${truncate(s.top_product_by_revenue.product, 24)}` : undefined} />
        <StatTile label="Countries represented" icon={Globe2} loading={summary.isLoading} value={s ? number(s.country_count) : undefined} sub={s ? `${s.top_country.country} holds ${pct(s.top_country.share_pct)}` : undefined} />

        {summary.error && <div className="md:col-span-2 lg:col-span-4"><Async query={{ isLoading: false, error: summary.error, refetch: summary.refetch }} /></div>}

        <RevenueCard months={months} loading={monthly.isLoading} error={monthly.error} retry={monthly.refetch} />
        <MovementCard months={months} loading={monthly.isLoading} error={monthly.error} retry={monthly.refetch} />
        <ProductCard />
        <CountryCard />
        <QuickActions months={months} />
      </div>
    </>
  )
}
