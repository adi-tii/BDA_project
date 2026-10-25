import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, ExternalLink, Info, Maximize2, Search, ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Lightbox } from '@/components/dialogs'
import { Async, CopyButton, EmptyState, ErrorState, PageHeader, Segmented, resultStatus } from '@/components/common'
import { api } from '@/lib/api'
import { useDataset } from '@/lib/dataset'
import { useCountries, useDataQuality, useGraphs, useHealth, useMonthly, useProductsQuantity, useProductsRevenue, useSummary } from '@/lib/queries'
import { exportCsv, formatDate, money, monthLabel, number, pct } from '@/lib/format'
import { cn } from '@/lib/utils'

const REASON_LABELS = {
  missing_customer_id: 'Missing customer ID',
  cancellation_rows: 'Cancellation rows',
  matched_cancelled_sales: 'Sales cancelled by a matched return',
  non_product_stock_code: 'Non-product stock codes',
  missing_description: 'Missing description',
  non_positive_unit_price: 'Zero or negative unit price',
  duplicate_records: 'Duplicate records',
  invalid_quantity: 'Invalid quantity',
  missing_invoice_date: 'Missing invoice date',
  non_positive_quantity: 'Zero or negative quantity',
}
const CANCEL_PARTS = [
  { key: 'matched_cancellations', label: 'Matched to one earlier sale', color: 'var(--chart-1)' },
  { key: 'ambiguous_cancellations', label: 'Ambiguous, left in place', color: 'var(--chart-4)' },
  { key: 'unmatched_cancellations', label: 'No matching sale found', color: 'var(--chart-2)' },
  { key: 'cancellation_missing_customer', label: 'Missing customer ID', color: 'var(--muted-foreground)' },
]
const CHART_TITLES = {
  '1_sales_by_product': 'Top products by revenue',
  '2_sales_by_country': 'Revenue by country',
  '3_top_selling_products': 'Top-selling products by units',
  '4_monthly_sales': 'Monthly revenue trend',
}
const prettyReason = (k) => REASON_LABELS[k] || k.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())
const prettyChart = (name) => CHART_TITLES[name] || name.replace(/^\d+_/, '').replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())

/* ---------- Verification seal ---------- */
function Seal({ health, isError, loading }) {
  const status = resultStatus(health, isError)
  const manifest = health?.results?.manifest
  const jobs = health?.results?.jobs_available?.length ?? 0
  const ok = status.key === 'verified'
  const Icon = isError ? ShieldAlert : ok ? ShieldCheck : status.key === 'running' ? ShieldQuestion : ShieldAlert
  const headline = isError ? 'Backend offline' : ok ? 'Verification passed' : status.key === 'running' ? 'Run in progress' : status.key === 'checking' ? 'Checking results' : 'Not verified'
  const detail = isError ? 'Start the API to read the manifest.' : `${jobs} of 4 result sets available. MapReduce output was compared with an independent calculation.`
  return (
    <Card className="lg:col-span-7">
      <CardContent className="pt-5">
        {loading ? <Skeleton className="h-52 w-full" /> : (
          <>
            <div className="flex items-start gap-4">
              <div className={cn('flex size-14 shrink-0 items-center justify-center rounded-2xl', ok ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground')}>
                {ok ? (
                  <svg viewBox="0 0 24 24" className="size-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 3 4.5 6v5.5c0 4.4 3.1 8.2 7.5 9.5 4.4-1.3 7.5-5.1 7.5-9.5V6L12 3Z" />
                    <path d="m8.5 12 2.5 2.5 4.5-5" className="seal-check" />
                  </svg>
                ) : <Icon className="size-8" />}
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-semibold tracking-tight">{headline}</h2>
                <p className="mt-0.5 max-w-xl text-[13px] text-muted-foreground">{detail}</p>
              </div>
              <Badge variant={status.variant} className="ml-auto">{status.label}</Badge>
            </div>
            <dl className="mt-6 grid gap-x-6 gap-y-4 border-t pt-4 sm:grid-cols-3">
              {[
                ['Execution mode', manifest?.execution_mode ?? '—'],
                ['Started', formatDate(manifest?.started_at)],
                ['Finished', formatDate(manifest?.finished_at)],
                ['Duration', manifest?.duration_seconds != null ? `${manifest.duration_seconds} s` : '—'],
                ['Cleaning policy', manifest?.cleaning_policy_version ?? '—'],
                ['Results updated', formatDate(health?.results?.results_updated_at)],
              ].map(([k, v]) => (
                <div key={k}><dt className="text-[13px] text-muted-foreground">{k}</dt><dd className="mt-0.5 text-sm font-medium">{v}</dd></div>
              ))}
            </dl>
            {manifest?.input_sha256 && (
              <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-muted/60 px-3 py-2">
                <span className="text-[13px] text-muted-foreground">Input SHA-256</span>
                <code className="min-w-0 flex-1 truncate font-mono text-xs" title={manifest.input_sha256}>{manifest.input_sha256}</code>
                <CopyButton text={manifest.input_sha256} />
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

/* ---------- Cross-check across jobs ---------- */
function CrossCheck() {
  const { isSynthetic } = useDataset()
  const summary = useSummary()
  const countries = useCountries()
  const monthly = useMonthly()
  const loading = summary.isLoading || countries.isLoading || monthly.isLoading
  const error = summary.error || countries.error || monthly.error
  const pence = (v) => Math.round(Number(v) * 100)
  const rows = !loading && !error ? [
    { label: 'Sales by product', value: pence(summary.data.total_revenue) },
    { label: 'Sales by country', value: pence(countries.data.reduce((s, c) => s + pence(c.revenue), 0) / 100) },
    { label: 'Monthly sales', value: pence(monthly.data.reduce((s, m) => s + pence(m.revenue), 0) / 100) },
  ] : []
  const agree = rows.length > 0 && rows.every((r) => r.value === rows[0].value)
  return (
    <Card className="lg:col-span-5">
      <CardHeader><div><CardTitle>Cross-check between jobs</CardTitle><CardDescription>Three separate MapReduce jobs should add up to the same revenue.</CardDescription></div></CardHeader>
      <CardContent>
        {loading ? <Skeleton className="h-40 w-full" /> : error ? <ErrorState error={error} onRetry={() => { summary.refetch(); countries.refetch(); monthly.refetch() }} /> : (
          <>
            <ul>
              {rows.map((r) => (
                <li key={r.label} className="flex items-center justify-between gap-3 border-b py-3 text-sm">
                  <span className="flex items-center gap-2"><CheckCircle2 className={cn('size-4', agree ? 'text-chart-1' : 'text-chart-4')} />{r.label}</span>
                  <span className="tnum font-medium">{money(r.value / 100)}</span>
                </li>
              ))}
            </ul>
            <div className={cn('mt-4 flex items-start gap-2 rounded-lg px-3 py-2.5 text-[13px]', agree ? 'bg-accent/60 text-accent-foreground' : 'bg-chart-4/15 text-foreground')}>
              {agree ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
              {agree ? 'All three totals match to the penny.' : `Totals differ by up to ${money((Math.max(...rows.map((r) => r.value)) - Math.min(...rows.map((r) => r.value))) / 100)}.`}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Computed in the browser from live API responses. The server-side check is <code className="font-mono">{isSynthetic ? 'scripts/verify_synthetic_results.py' : 'scripts/verify_results.py'}</code>.</p>
          </>
        )}
      </CardContent>
    </Card>
  )
}

/* ---------- Data-quality report ---------- */
function DataQuality() {
  const query = useDataQuality()
  const report = query.data
  const model = useMemo(() => {
    if (!report) return null
    const c = report.counts || {}
    const reasons = { ...(report.rejected_rows_by_reason || {}), duplicate_records: c.duplicate_records ?? 0 }
    const entries = Object.entries(reasons).sort((a, b) => b[1] - a[1])
    const removed = c.rows_removed ?? 0
    const reasonSum = entries.reduce((s, [, v]) => s + v, 0)
    const cancelSum = CANCEL_PARTS.reduce((s, p) => s + (c[p.key] ?? 0), 0)
    return {
      c, removed,
      kept: c.output_rows ?? 0,
      input: c.input_rows ?? 0,
      active: entries.filter(([, v]) => v > 0),
      zero: entries.filter(([, v]) => v === 0).map(([k]) => k),
      reconciles: reasonSum === removed,
      reasonSum,
      cancelRows: report.rejected_rows_by_reason?.cancellation_rows ?? 0,
      cancelSum,
    }
  }, [report])

  if (report?.dataset_type === 'synthetic_benchmark') {
    return (
      <Card className="lg:col-span-12">
        <CardHeader><div><CardTitle>Synthetic benchmark validation</CardTitle><CardDescription>Quality metadata for the active 5 GB synthetic dataset.</CardDescription></div><Badge variant="warning">Synthetic data</Badge></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>This dataset is generated for scalability testing. Cleaning, cancellation and rejected-row statistics belong to the real dataset (switch to Real data to see them).</p>
          <p className="text-muted-foreground">The pipeline independently recomputes product revenue, country revenue, product quantity, and monthly revenue from all TSV partitions and compares them with the MapReduce outputs.</p>
          <p>Input rows: <strong>{number(Number(report.counts?.input_rows) || 0)}</strong> · Input size: <strong>{number(Number(report.input_bytes) || 0)} bytes</strong></p>
        </CardContent>
      </Card>
    )
  }

  if (query.isLoading) return <Card className="lg:col-span-12 p-5"><Skeleton className="h-64 w-full" /></Card>
  if (query.error) {
    const missing = query.error.status === 404
    return (
      <Card className="lg:col-span-12">
        <CardHeader><div><CardTitle>Data-quality report</CardTitle><CardDescription>What the cleaner removed from the raw file, and why.</CardDescription></div></CardHeader>
        <CardContent>
          <div className="flex items-start gap-3 rounded-lg border bg-muted/50 p-4 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-chart-4" />
            <div>
              <p className="font-medium">{missing ? 'The running backend does not serve this report yet' : 'The report could not be loaded'}</p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {missing
                  ? <>Update <code className="font-mono text-xs">backend/main.py</code> with the <code className="font-mono text-xs">GET /api/data-quality</code> endpoint and restart the API. The cleaner already writes <code className="font-mono text-xs">data_quality_report.json</code> into the dataset's results folder.</>
                  : query.error.message}
              </p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => query.refetch()}>Check again</Button>
            </div>
          </div>
        </CardContent>
      </Card>
    )
  }
  const { c, removed, kept, input, active, zero, reconciles, reasonSum, cancelRows, cancelSum } = model
  const removedPct = input ? (removed / input) * 100 : 0
  const maxReason = active[0]?.[1] || 1
  const policy = report.cleaning_policy || {}
  return (
    <Card className="lg:col-span-12">
      <CardHeader>
        <div><CardTitle>Data-quality report</CardTitle><CardDescription>What the cleaner removed from the raw file, and why. Policy version {policy.version ?? 'not recorded'}.</CardDescription></div>
        <Badge variant={reconciles ? 'success' : 'warning'}>{reconciles ? 'Reasons add up to rows removed' : 'Reasons do not add up'}</Badge>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div><div className="text-[13px] text-muted-foreground">Raw rows in</div><div className="tnum text-2xl font-semibold">{number(input)}</div></div>
            <div><div className="text-[13px] text-muted-foreground">Removed</div><div className="tnum text-2xl font-semibold text-primary">{number(removed)} <span className="text-base font-medium text-muted-foreground">{pct(removedPct)}</span></div></div>
            <div><div className="text-[13px] text-muted-foreground">Clean rows out</div><div className="tnum text-2xl font-semibold">{number(kept)}</div></div>
          </div>
          <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${pct(100 - removedPct)} of rows kept, ${pct(removedPct)} removed`}>
            <div className="bg-chart-1" style={{ width: `${100 - removedPct}%` }} />
            <div className="bg-primary" style={{ width: `${removedPct}%` }} />
          </div>
          <div className="mt-1.5 flex justify-between text-xs text-muted-foreground"><span>Kept {pct(100 - removedPct)}</span><span>Removed {pct(removedPct)}</span></div>

          <h3 className="mt-6 text-sm font-medium">Why rows were removed</h3>
          <ul className="mt-3 space-y-3">
            {active.map(([key, value]) => (
              <li key={key}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span>{prettyReason(key)}</span>
                  <span className="tnum shrink-0"><span className="font-medium">{number(value)}</span> <span className="text-[13px] text-muted-foreground">{pct(removed ? (value / removed) * 100 : 0)}</span></span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-chart-1" style={{ width: `${(value / maxReason) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13px] text-muted-foreground">
            Reasons total {number(reasonSum)} rows{reconciles ? `, exactly the ${number(removed)} removed.` : `, but ${number(removed)} were removed.`}
            {zero.length > 0 && ` No rows were rejected for: ${zero.map((k) => prettyReason(k).toLowerCase()).join(', ')}.`}
          </p>
        </div>

        <div className="space-y-6 lg:col-span-5">
          <div>
            <h3 className="text-sm font-medium">What happened to cancellations</h3>
            <p className="mt-0.5 text-[13px] text-muted-foreground">{number(cancelRows)} cancellation rows, split by how they were handled.</p>
            <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label="Cancellation handling breakdown">
              {CANCEL_PARTS.map((p) => <div key={p.key} style={{ width: `${cancelSum ? ((c[p.key] ?? 0) / cancelSum) * 100 : 0}%`, background: p.color }} />)}
            </div>
            <ul className="mt-3 space-y-1.5 text-[13px]">
              {CANCEL_PARTS.map((p) => (
                <li key={p.key} className="flex items-center gap-2">
                  <span className="size-2.5 rounded-[3px] border" style={{ background: p.color }} />
                  <span className="flex-1">{p.label}</span>
                  <span className="tnum font-medium">{number(c[p.key] ?? 0)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">{cancelSum === cancelRows ? 'The four groups add up to all cancellation rows.' : `The groups total ${number(cancelSum)}, not ${number(cancelRows)}.`}</p>
          </div>
          <div>
            <h3 className="text-sm font-medium">Cleaning policy</h3>
            <dl className="mt-2 space-y-3 text-[13px]">
              {[['Cancellations', policy.cancellation_matching], ['Money', policy.money], ['Product identity', policy.product_identity]].filter(([, v]) => v).map(([k, v]) => (
                <div key={k}><dt className="font-medium">{k}</dt><dd className="mt-0.5 leading-relaxed text-muted-foreground">{v}</dd></div>
              ))}
            </dl>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

/* ---------- Generated charts gallery ---------- */
function Gallery() {
  const query = useGraphs()
  const [index, setIndex] = useState(null)
  const [failed, setFailed] = useState({})
  const items = (query.data || []).map((g) => ({ title: prettyChart(g.name), caption: `${g.url} · rendered by scripts/visualize.py`, src: api.graphUrl(g.url), name: g.name }))
  const step = (d) => setIndex((i) => (i == null ? i : (i + d + items.length) % items.length))
  return (
    <Card className="lg:col-span-12">
      <CardHeader><div><CardTitle>Generated charts</CardTitle><CardDescription>Static images produced by the pipeline and served by <code className="font-mono text-xs">/api/graphs</code>. Select one to enlarge.</CardDescription></div><Badge>{items.length} charts</Badge></CardHeader>
      <CardContent>
        <Async query={query} skeleton={<div className="grid gap-4 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-64" />)}</div>}>
          {!items.length ? <EmptyState title="No charts yet" detail="Run the pipeline to generate them." /> : (
            <div className="grid gap-4 sm:grid-cols-2">
              {items.map((it, i) => (
                <figure key={it.name} className="group overflow-hidden rounded-xl border bg-background/40">
                  <button type="button" onClick={() => setIndex(i)} className="relative block w-full bg-[#fcfcfb] p-2" aria-label={`Enlarge ${it.title}`}>
                    {failed[it.name] ? (
                      <div className="flex h-48 items-center justify-center text-sm text-neutral-500">Image could not be loaded</div>
                    ) : (
                      <img src={it.src} alt={it.title} loading="lazy" onError={() => setFailed((f) => ({ ...f, [it.name]: true }))} className="mx-auto h-52 w-full object-contain" />
                    )}
                    <span className="absolute right-3 top-3 flex size-7 items-center justify-center rounded-md bg-neutral-900/70 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"><Maximize2 className="size-3.5" /></span>
                  </button>
                  <figcaption className="flex items-center justify-between gap-2 border-t px-3.5 py-2.5 text-sm">
                    <span className="truncate font-medium">{it.title}</span>
                    <a href={it.src} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 text-[13px] text-accent-foreground hover:underline" aria-label={`Open ${it.title} in a new tab`}>Open <ExternalLink className="size-3.5" /></a>
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </Async>
        <Lightbox item={index == null ? null : items[index]} onClose={() => setIndex(null)} onPrev={() => step(-1)} onNext={() => step(1)} />
      </CardContent>
    </Card>
  )
}

/* ---------- Result inspector ---------- */
const TABS = [
  { value: 'sales_by_product', label: 'Sales by product' },
  { value: 'sales_by_country', label: 'Sales by country' },
  { value: 'top_selling_products', label: 'Top-selling products' },
  { value: 'monthly_sales', label: 'Monthly sales' },
]
const COLUMNS = {
  sales_by_product: [['rank', 'Rank'], ['product', 'Product'], ['product_raw', 'Raw key'], ['stock_code', 'Stock code'], ['revenue', 'Revenue', 'money'], ['share_pct', 'Share', 'pct']],
  top_selling_products: [['rank', 'Rank'], ['product', 'Product'], ['product_raw', 'Raw key'], ['stock_code', 'Stock code'], ['units_sold', 'Units', 'number'], ['share_pct', 'Share', 'pct']],
  sales_by_country: [['rank', 'Rank'], ['country', 'Country'], ['revenue', 'Revenue', 'money'], ['share_pct', 'Share', 'pct']],
  monthly_sales: [['month', 'Month', 'month'], ['revenue', 'Revenue', 'money'], ['change_pct', 'Change on previous month', 'change']],
}
const FORMAT = {
  money: (v) => money(v), pct: (v) => pct(v, 2), number: (v) => number(v), month: (v) => monthLabel(v),
  change: (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${Number(v).toFixed(1)}%`),
}

function Inspector() {
  const [tab, setTab] = useState('sales_by_product')
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(100)
  const byProduct = useProductsRevenue(tab === 'sales_by_product')
  const byUnits = useProductsQuantity(tab === 'top_selling_products')
  const byCountry = useCountries()
  const byMonth = useMonthly()
  const query = { sales_by_product: byProduct, top_selling_products: byUnits, sales_by_country: byCountry, monthly_sales: byMonth }[tab]
  const cols = COLUMNS[tab]
  const rows = useMemo(() => {
    const data = query.data || []
    const q = search.trim().toLowerCase()
    return q ? data.filter((r) => Object.values(r).join(' ').toLowerCase().includes(q)) : data
  }, [query.data, search])
  const switchTab = (v) => { setTab(v); setShown(100); setSearch('') }
  return (
    <Card className="lg:col-span-12">
      <CardHeader className="flex-wrap">
        <div><CardTitle>MapReduce result inspector</CardTitle><CardDescription>Rows exactly as the backend returns them for each result set.</CardDescription></div>
        <Button variant="outline" size="sm" disabled={!rows.length} onClick={() => exportCsv(`${tab}.csv`, rows)}><Download className="size-4" /> Export this result</Button>
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="thin-scroll max-w-full overflow-x-auto"><Segmented value={tab} onChange={switchTab} label="Result set" options={TABS} /></div>
          <div className="relative min-w-52 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input value={search} onChange={(e) => { setSearch(e.target.value); setShown(100) }} placeholder="Filter rows" aria-label="Filter rows" className="h-9 w-full rounded-lg border bg-input pl-9 pr-3 text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring" />
          </div>
        </div>
        <Async query={query} skeleton={<Skeleton className="h-72 w-full" />}>
          {!rows.length ? <EmptyState title="No rows" detail={search ? `Nothing matches “${search}”.` : 'This result set is empty.'} /> : (
            <>
              <div className="thin-scroll max-h-96 overflow-auto rounded-lg border">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="sticky top-0 z-10 bg-card text-left text-[13px] text-muted-foreground shadow-[0_1px_0_var(--border)]">
                    <tr>{cols.map(([k, label, f]) => <th key={k} className={cn('px-3 py-2.5 font-medium', f && f !== 'month' && 'text-right')}>{label}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, shown).map((r, i) => (
                      <tr key={`${r.product_raw || r.country || r.month}-${i}`} className="border-t hover:bg-muted/50">
                        {cols.map(([k, , f]) => (
                          <td key={k} className={cn('px-3 py-2', f && f !== 'month' ? 'tnum text-right' : '', k === 'product_raw' && 'font-mono text-xs text-muted-foreground', k === 'stock_code' && 'font-mono text-[13px]')}>
                            {f ? FORMAT[f](r[k]) : r[k] ?? '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex items-center justify-between gap-3 text-[13px] text-muted-foreground">
                <span>Showing {number(Math.min(shown, rows.length))} of {number(rows.length)} rows</span>
                {shown < rows.length && <Button variant="outline" size="sm" onClick={() => setShown((n) => n + 200)}>Show more</Button>}
              </div>
            </>
          )}
        </Async>
      </CardContent>
    </Card>
  )
}

export default function DataVerification() {
  const health = useHealth()
  return (
    <>
      <PageHeader title="Data & verification" description="Evidence behind the numbers: the verification manifest, cross-checks between jobs, what cleaning removed and the charts the pipeline produced." />
      <div className="grid gap-4 lg:grid-cols-12">
        <Seal health={health.data} isError={health.isError} loading={health.isLoading} />
        <CrossCheck />
        <DataQuality />
        <Gallery />
        <Inspector />
      </div>
    </>
  )
}
