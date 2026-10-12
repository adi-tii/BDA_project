import { useDeferredValue, useMemo, useState } from 'react'
import { Download, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { PriceVolumeScatter } from '@/components/PriceVolumeScatter'
import { Async, EmptyState, PageHeader, Segmented, StatTile } from '@/components/common'
import { useProducts } from '@/lib/queries'
import { exportCsv, money, number, pct } from '@/lib/format'
import { cn } from '@/lib/utils'

const PAGE = 100

export default function Products() {
  const products = useProducts()
  const [query, setQuery] = useState('')
  const [metric, setMetric] = useState('revenue')
  const [shown, setShown] = useState(PAGE)
  const [selectedKey, setSelectedKey] = useState(null)
  const deferred = useDeferredValue(query.trim().toLowerCase())
  const rows = products.data

  const rankKey = metric === 'revenue' ? 'revenue_rank' : 'units_rank'
  const shareKey = metric === 'revenue' ? 'revenue_share' : 'units_share'

  const matches = useMemo(() => {
    if (!rows) return []
    const list = rows.filter((p) => p[rankKey] != null && (!deferred || p.product_raw.toLowerCase().includes(deferred)))
    return list.sort((a, b) => a[rankKey] - b[rankKey])
  }, [rows, deferred, rankKey])

  const visible = matches.slice(0, shown)
  const selected = (rows && rows.find((p) => p.product_raw === selectedKey)) || matches[0] || null
  const catalogueAvg = useMemo(() => {
    if (!rows) return null
    const rev = rows.reduce((s, p) => s + (p.revenue || 0), 0)
    const units = rows.reduce((s, p) => s + (p.units_sold || 0), 0)
    return units ? rev / units : null
  }, [rows])
  const maxShare = useMemo(() => (rows ? Math.max(0.0001, ...rows.map((p) => p[shareKey] || 0)) : 1), [rows, shareKey])
  const top10Share = useMemo(() => (rows ? rows.filter((p) => p[rankKey] != null && p[rankKey] <= 10).reduce((s, p) => s + (p[shareKey] || 0), 0) : null), [rows, rankKey, shareKey])
  const matchPerUnit = useMemo(() => {
    const rev = matches.reduce((s, p) => s + (p.revenue || 0), 0)
    const units = matches.reduce((s, p) => s + (p.units_sold || 0), 0)
    return units ? rev / units : null
  }, [matches])

  const points = useMemo(() => (rows || []).filter((p) => p.revenue > 0 && p.units_sold > 0), [rows])
  const matchedPoints = useMemo(() => (deferred ? points.filter((p) => p.product_raw.toLowerCase().includes(deferred)) : []), [points, deferred])

  const onSearch = (v) => { setQuery(v); setShown(PAGE) }
  const exportRows = () => exportCsv('products.csv', matches.map((p) => ({
    revenue_rank: p.revenue_rank, units_rank: p.units_rank, product: p.product, stock_code: p.stock_code,
    revenue_gbp: p.revenue, units_sold: p.units_sold, revenue_share_pct: p.revenue_share, units_share_pct: p.units_share,
  })))

  return (
    <>
      <PageHeader
        title="Product explorer"
        description="Search every product by name or stock code and compare revenue with units sold."
        actions={<Button variant="outline" onClick={exportRows} disabled={!matches.length}><Download className="size-4" /> Export CSV</Button>}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-64 flex-1 sm:max-w-lg">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search product name or stock code"
            aria-label="Search products"
            className="h-10 w-full rounded-lg border bg-input pl-9 pr-9 text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
          />
          {query && (
            <button type="button" onClick={() => onSearch('')} aria-label="Clear search" className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
              <X className="size-4" />
            </button>
          )}
        </div>
        <Segmented value={metric} onChange={(v) => { setMetric(v); setShown(PAGE) }} label="Rank by" options={[{ value: 'revenue', label: 'By revenue' }, { value: 'quantity', label: 'By quantity' }]} />
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <StatTile className="lg:col-span-4" label={deferred ? 'Products matching' : 'Products ranked'} loading={products.isLoading} value={rows ? number(matches.length) : undefined} sub={rows ? `of ${number(rows.length)} products in the results` : undefined} />
        <StatTile className="lg:col-span-4" label={`Top 10 hold (${metric === 'revenue' ? 'revenue' : 'units'})`} loading={products.isLoading} value={top10Share != null ? pct(top10Share) : undefined} sub="Share of the total held by the ten best products" />
        <StatTile className="lg:col-span-4" label={deferred ? 'Revenue per unit, matches' : 'Revenue per unit, all'} loading={products.isLoading} value={matchPerUnit != null ? money(matchPerUnit) : undefined} sub="Derived: revenue divided by units sold" />

        <div className="lg:col-span-8">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Product rankings</CardTitle>
                <CardDescription>Select a row to inspect it. Ranks are across all products, not just the matches.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              <Async query={products} skeleton={<div className="space-y-2 px-5 pb-5">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>}>
                {!matches.length ? (
                  <EmptyState title="No products match" detail={`Nothing matches “${query}”. Try a stock code or part of the name.`} />
                ) : (
                  <>
                    <div className="thin-scroll max-h-[34rem] overflow-auto border-t">
                      <table className="w-full min-w-[640px] text-sm">
                        <thead className="sticky top-0 z-10 bg-card text-left text-[13px] text-muted-foreground shadow-[0_1px_0_var(--border)]">
                          <tr>
                            <th className="w-14 py-2.5 pl-5 pr-2 font-medium">Rank</th>
                            <th className="px-2 py-2.5 font-medium">Product</th>
                            <th className="px-2 py-2.5 font-medium">Stock code</th>
                            <th className="px-2 py-2.5 text-right font-medium">Revenue</th>
                            <th className="px-2 py-2.5 text-right font-medium">Units</th>
                            <th className="w-40 py-2.5 pl-4 pr-5 font-medium">Share</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visible.map((p) => {
                            const active = selected?.product_raw === p.product_raw
                            return (
                              <tr key={p.product_raw} onClick={() => setSelectedKey(p.product_raw)} className={cn('cursor-pointer border-t transition-colors hover:bg-muted/60', active && 'bg-accent/50 hover:bg-accent/50')}>
                                <td className="tnum py-2.5 pl-5 pr-2 text-muted-foreground">{p[rankKey]}</td>
                                <td className="max-w-[320px] px-2 py-2.5">
                                  <button type="button" onClick={() => setSelectedKey(p.product_raw)} className="block max-w-full truncate text-left font-medium hover:underline" title={p.product} aria-pressed={active}>{p.product}</button>
                                </td>
                                <td className="px-2 py-2.5 font-mono text-[13px] text-muted-foreground">{p.stock_code}</td>
                                <td className={cn('tnum px-2 py-2.5 text-right', metric === 'revenue' && 'font-medium')}>{p.revenue != null ? money(p.revenue) : '—'}</td>
                                <td className={cn('tnum px-2 py-2.5 text-right', metric === 'quantity' && 'font-medium')}>{p.units_sold != null ? number(p.units_sold) : '—'}</td>
                                <td className="py-2.5 pl-4 pr-5">
                                  <div className="flex items-center gap-2">
                                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-chart-1" style={{ width: `${Math.min(100, ((p[shareKey] || 0) / maxShare) * 100)}%` }} /></div>
                                    <span className="tnum w-12 text-right text-[13px] text-muted-foreground">{pct(p[shareKey], 2)}</span>
                                  </div>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t px-5 py-3 text-[13px] text-muted-foreground">
                      <span>Showing {number(visible.length)} of {number(matches.length)}</span>
                      {visible.length < matches.length && <Button variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, matches.length - visible.length)} more</Button>}
                    </div>
                  </>
                )}
              </Async>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-4 lg:sticky lg:top-20 lg:self-start">
          <Card>
            <CardHeader><div><CardTitle>Selected product</CardTitle><CardDescription>Details from both result sets</CardDescription></div></CardHeader>
            <CardContent>
              {!selected ? <EmptyState title="No product selected" detail="Pick a row in the table." /> : (
                <>
                  <div className="text-lg font-semibold leading-snug tracking-tight">{selected.product}</div>
                  <div className="mt-0.5 font-mono text-[13px] text-muted-foreground">Stock code {selected.stock_code}</div>
                  <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                    {[
                      ['Revenue', selected.revenue != null ? money(selected.revenue) : '—'],
                      ['Units sold', selected.units_sold != null ? number(selected.units_sold) : '—'],
                      ['Revenue rank', selected.revenue_rank ? `#${selected.revenue_rank}` : '—'],
                      ['Units rank', selected.units_rank ? `#${selected.units_rank}` : '—'],
                      ['Revenue share', selected.revenue_share != null ? pct(selected.revenue_share, 2) : '—'],
                      ['Units share', selected.units_share != null ? pct(selected.units_share, 2) : '—'],
                    ].map(([k, v]) => (
                      <div key={k}><dt className="text-[13px] text-muted-foreground">{k}</dt><dd className="tnum mt-0.5 font-semibold">{v}</dd></div>
                    ))}
                  </dl>
                  {selected.unit_price != null && catalogueAvg != null && (
                    <p className="mt-4 rounded-lg bg-muted px-3 py-2 text-[13px] text-muted-foreground">
                      <span className="tnum font-medium text-foreground">{money(selected.unit_price)}</span> per unit, {(selected.unit_price / catalogueAvg).toFixed(1)}× the catalogue average of {money(catalogueAvg)}. Derived from revenue and units.
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><div><CardTitle>Price against volume</CardTitle><CardDescription>Each dot is a product, on log scales</CardDescription></div></CardHeader>
            <CardContent>
              {products.isLoading ? <Skeleton className="h-60 w-full" /> : (
                <PriceVolumeScatter points={points} matched={matchedPoints} selected={selected} onSelect={setSelectedKey} />
              )}
              <p className="mt-1 text-xs text-muted-foreground">Orange: selected. {deferred ? 'Yellow: search matches.' : 'Search to highlight matches.'}</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  )
}
