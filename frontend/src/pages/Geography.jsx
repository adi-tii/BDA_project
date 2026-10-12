import { useMemo, useState } from 'react'
import { Download, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Async, EmptyState, PageHeader, Segmented, StatTile } from '@/components/common'
import { useCountries } from '@/lib/queries'
import { exportCsv, money, moneyShort, number, pct } from '@/lib/format'
import { cn } from '@/lib/utils'

function median(values) {
  const s = [...values].sort((a, b) => a - b)
  if (!s.length) return 0
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export default function Geography() {
  const query = useCountries()
  const [search, setSearch] = useState('')
  const [scale, setScale] = useState('rest')
  const [view, setView] = useState('bars')
  const [selectedName, setSelectedName] = useState(null)
  const data = query.data || []
  const leader = data[0]

  const total = useMemo(() => data.reduce((s, c) => s + c.revenue, 0), [data])
  const cumulative = useMemo(() => {
    let acc = 0
    return Object.fromEntries(data.map((c) => [c.country, (acc += c.share_pct)]))
  }, [data])
  const concentration = useMemo(() => [1, 3, 5, 10].map((n) => ({ n, share: data.slice(0, n).reduce((s, c) => s + c.share_pct, 0) })), [data])
  const med = useMemo(() => median(data.map((c) => c.revenue)), [data])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? data.filter((c) => c.country.toLowerCase().includes(q)) : data
  }, [data, search])
  const scaleMax = scale === 'rest' && data.length > 1 ? data[1].revenue : leader?.revenue || 1
  const selected = data.find((c) => c.country === selectedName) || leader

  return (
    <>
      <PageHeader
        title="Geographic insights"
        description="Where recorded revenue concentrates. Country revenue shows the distribution of recorded sales, not profit or shipping destinations."
        actions={<Button variant="outline" onClick={() => exportCsv('countries.csv', data.map((c) => ({ rank: c.rank, country: c.country, revenue_gbp: c.revenue, share_pct: c.share_pct })))} disabled={!data.length}><Download className="size-4" /> Export CSV</Button>}
      />

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="flex flex-col justify-between p-5 lg:col-span-5">
          <div className="text-[13px] text-muted-foreground">Leading market</div>
          {query.isLoading ? <Skeleton className="mt-3 h-24 w-full" /> : leader ? (
            <div>
              <div className="mt-2 text-3xl font-semibold tracking-tight">{leader.country}</div>
              <div className="tnum mt-1 text-[13px] text-muted-foreground">{money(leader.revenue)} of {money(total)}</div>
              <div className="mt-4 flex items-end gap-3">
                <div className="tnum text-5xl font-semibold leading-none tracking-tight text-primary">{pct(leader.share_pct)}</div>
                <div className="pb-1 text-[13px] text-muted-foreground">of recorded revenue</div>
              </div>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${leader.country} holds ${pct(leader.share_pct)} of revenue`}>
                <div className="h-full rounded-full bg-primary" style={{ width: `${leader.share_pct}%` }} />
              </div>
            </div>
          ) : null}
        </Card>

        <Card className="p-5 lg:col-span-4">
          <div className="text-[13px] text-muted-foreground">Concentration</div>
          <div className="mt-1 text-sm font-medium">Share of revenue held by the biggest markets</div>
          {query.isLoading ? <Skeleton className="mt-4 h-28 w-full" /> : (
            <ul className="mt-4 space-y-3">
              {concentration.map((c) => (
                <li key={c.n}>
                  <div className="flex items-center justify-between text-[13px]">
                    <span>{c.n === 1 ? 'Top market' : `Top ${c.n} markets`}</span>
                    <span className="tnum font-medium">{pct(c.share)}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-chart-1" style={{ width: `${c.share}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-3 lg:grid-cols-1">
          <StatTile label="Countries represented" loading={query.isLoading} value={data.length ? number(data.length) : undefined} sub="From the sales-by-country job" />
          <StatTile label="Rest of world" loading={query.isLoading} value={leader ? moneyShort(total - leader.revenue) : undefined} sub={leader ? `Revenue outside ${leader.country}` : undefined} />
        </div>

        <Card className="lg:col-span-8">
          <CardHeader className="flex-wrap">
            <div>
              <CardTitle>Country revenue leaderboard</CardTitle>
              <CardDescription>
                {view === 'bars' && scale === 'rest' ? `Bars are scaled to ${data[1]?.country ?? 'the runner-up'}, so smaller markets stay readable. The leader's bar is cut off.` : 'Ranked by recorded revenue.'}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <div className="relative min-w-52 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search countries" aria-label="Search countries" className="h-9 w-full rounded-lg border bg-input pl-9 pr-8 text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring" />
                {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-4" /></button>}
              </div>
              {view === 'bars' && <Segmented value={scale} onChange={setScale} label="Bar scale" options={[{ value: 'rest', label: 'Rest of world' }, { value: 'full', label: 'Full scale' }]} />}
              <Segmented value={view} onChange={setView} label="View" options={[{ value: 'bars', label: 'Bars' }, { value: 'table', label: 'Table' }]} />
            </div>
            <Async query={query} skeleton={<Skeleton className="h-96 w-full" />}>
              {!filtered.length ? <EmptyState title="No countries match" detail={`Nothing matches “${search}”.`} /> : view === 'bars' ? (
                <ul className="thin-scroll max-h-[32rem] space-y-1 overflow-auto pr-1">
                  {filtered.map((c) => {
                    const width = Math.min(100, (c.revenue / scaleMax) * 100)
                    const cut = c.revenue > scaleMax
                    const active = selected?.country === c.country
                    return (
                      <li key={c.country}>
                        <button type="button" onClick={() => setSelectedName(c.country)} aria-pressed={active} className={cn('grid w-full grid-cols-[2rem_minmax(7rem,12rem)_1fr_auto] items-center gap-4 rounded-lg border border-transparent px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted/60', active && 'border-accent bg-accent/50 hover:bg-accent/50')}>
                          <span className="tnum text-[13px] text-muted-foreground">{c.rank}</span>
                          <span className="truncate font-medium">{c.country}</span>
                          <span className="relative h-2 overflow-hidden rounded-full bg-muted">
                            <span className="absolute inset-y-0 left-0 rounded-full bg-chart-1" style={{ width: `${width}%` }} />
                            {cut && <span className="absolute inset-y-0 right-3 w-1 -skew-x-[30deg] bg-card" />}
                          </span>
                          <span className="tnum flex w-44 items-baseline justify-end gap-3 text-right text-[13px]"><span className="font-medium">{money(c.revenue)}</span><span className="w-12 text-muted-foreground">{pct(c.share_pct, 2)}</span></span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <div className="thin-scroll max-h-[32rem] overflow-auto rounded-lg border">
                  <table className="w-full min-w-[480px] text-sm">
                    <thead className="sticky top-0 bg-card text-left text-[13px] text-muted-foreground shadow-[0_1px_0_var(--border)]">
                      <tr><th className="w-14 py-2.5 pl-4 font-medium">Rank</th><th className="px-2 py-2.5 font-medium">Country</th><th className="px-2 py-2.5 text-right font-medium">Revenue</th><th className="px-2 py-2.5 text-right font-medium">Share</th><th className="py-2.5 pl-2 pr-4 text-right font-medium">Cumulative</th></tr>
                    </thead>
                    <tbody>
                      {filtered.map((c) => (
                        <tr key={c.country} onClick={() => setSelectedName(c.country)} className={cn('cursor-pointer border-t hover:bg-muted/60', selected?.country === c.country && 'bg-accent/50')}>
                          <td className="tnum py-2.5 pl-4 text-muted-foreground">{c.rank}</td>
                          <td className="px-2 py-2.5 font-medium">{c.country}</td>
                          <td className="tnum px-2 py-2.5 text-right">{money(c.revenue)}</td>
                          <td className="tnum px-2 py-2.5 text-right">{pct(c.share_pct, 2)}</td>
                          <td className="tnum py-2.5 pl-2 pr-4 text-right text-muted-foreground">{pct(cumulative[c.country], 1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Async>
            {!query.isLoading && !query.error && <p className="mt-3 text-[13px] text-muted-foreground">Showing {filtered.length} of {data.length} countries</p>}
          </CardContent>
        </Card>

        <Card className="lg:col-span-4 lg:sticky lg:top-20 lg:self-start">
          <CardHeader><div><CardTitle>Selected market</CardTitle><CardDescription>Details from the country aggregation</CardDescription></div></CardHeader>
          <CardContent>
            {!selected ? <EmptyState title="No country selected" /> : (
              <>
                <div className="text-2xl font-semibold tracking-tight">{selected.country}</div>
                <div className="mt-1 text-[13px] text-muted-foreground">Rank {selected.rank} of {data.length}</div>
                <dl className="mt-4 grid gap-3 text-sm">
                  <div className="flex items-baseline justify-between border-b pb-3"><dt className="text-muted-foreground">Recorded revenue</dt><dd className="tnum text-lg font-semibold">{money(selected.revenue)}</dd></div>
                  <div className="flex items-baseline justify-between border-b pb-3"><dt className="text-muted-foreground">Share of total</dt><dd className="tnum font-semibold">{pct(selected.share_pct, 2)}</dd></div>
                  <div className="flex items-baseline justify-between border-b pb-3"><dt className="text-muted-foreground">Cumulative share to this rank</dt><dd className="tnum font-semibold">{pct(cumulative[selected.country], 1)}</dd></div>
                  <div className="flex items-baseline justify-between"><dt className="text-muted-foreground">Against the median country</dt><dd className="tnum font-semibold">{med ? `${(selected.revenue / med).toFixed(1)}×` : '—'}</dd></div>
                </dl>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(1, selected.share_pct)}%` }} /></div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
