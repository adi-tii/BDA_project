import React, { Suspense, lazy, useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { Activity, BarChart3, Boxes, Globe2, LayoutDashboard, Menu, Moon, PackageSearch, RefreshCw, ShieldCheck, Sun, Workflow, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { resultStatus } from '@/components/common'
import { useHealth } from '@/lib/queries'
import { DatasetBanner, DatasetSwitch } from '@/components/DatasetBar'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

const Overview = lazy(() => import('./pages/Overview.jsx'))
const Analytics = lazy(() => import('./pages/Analytics.jsx'))
const Products = lazy(() => import('./pages/Products.jsx'))
const Geography = lazy(() => import('./pages/Geography.jsx'))
const Pipeline = lazy(() => import('./pages/Pipeline.jsx'))
const DataVerification = lazy(() => import('./pages/DataVerification.jsx'))

const NAV = [
  { group: 'Workspace', items: [
    { label: 'Overview', to: '/', icon: LayoutDashboard },
    { label: 'Sales analytics', to: '/analytics', icon: BarChart3 },
    { label: 'Product explorer', to: '/products', icon: PackageSearch },
    { label: 'Geographic insights', to: '/geography', icon: Globe2 },
  ] },
  { group: 'Engineering', items: [
    { label: 'Hadoop pipeline', to: '/pipeline', icon: Workflow },
    { label: 'Data & verification', to: '/data', icon: ShieldCheck },
  ] },
]
const FLAT_NAV = NAV.flatMap((g) => g.items)

class RouteBoundary extends React.Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error) { console.error('RetailIQ page error:', error) }
  componentDidUpdate(prev) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className="mx-auto mt-16 max-w-xl rounded-xl border bg-card p-6">
        <div className="flex size-10 items-center justify-center rounded-lg bg-destructive/15 text-destructive"><Activity className="size-5" /></div>
        <h2 className="mt-4 text-lg font-semibold tracking-tight">This page hit an error</h2>
        <p className="mt-1 text-sm text-muted-foreground">The rest of RetailIQ still works. Try again, or open another page.</p>
        <pre className="thin-scroll mt-4 max-h-32 overflow-auto rounded-md bg-muted p-3 font-mono text-xs text-muted-foreground">{String(this.state.error?.message || this.state.error)}</pre>
        <div className="mt-4 flex gap-2">
          <Button onClick={() => this.setState({ error: null })}>Try again</Button>
          <Button variant="outline" onClick={() => window.location.reload()}>Reload page</Button>
        </div>
      </div>
    )
  }
}

function PageFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-9 w-64" />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      <Skeleton className="h-72" />
    </div>
  )
}

function Sidebar({ open, onClose, health, isError }) {
  const status = resultStatus(health, isError)
  const jobs = health?.results?.jobs_available?.length ?? 0
  return (
    <>
      {open && <button className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={onClose} aria-label="Close navigation" />}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-14 items-center gap-2.5 px-4">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Boxes className="size-[18px]" /></div>
          <div className="text-[17px] font-semibold tracking-tight">Retail<span className="text-primary">IQ</span></div>
          <Button variant="ghost" size="icon" className="ml-auto lg:hidden" onClick={onClose} aria-label="Close menu"><X className="size-4" /></Button>
        </div>
        <nav className="thin-scroll flex-1 overflow-y-auto px-3 py-2" aria-label="Main">
          {NAV.map((g) => (
            <div key={g.group} className="mb-5">
              <div className="px-2 pb-1.5 text-xs font-medium text-muted-foreground">{g.group}</div>
              <ul className="space-y-0.5">
                {g.items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.to === '/'}
                      className={({ isActive }) => cn(
                        'flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors',
                        isActive ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-muted-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-foreground',
                      )}
                    >
                      <item.icon className="size-[18px]" />
                      {item.label}
                      {item.to === '/pipeline' && status.key === 'running' && <span className="pulse-dot ml-auto size-2 rounded-full bg-primary" aria-label="Pipeline running" />}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="m-3 rounded-xl border bg-card/60 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium">Hadoop MapReduce</span>
            <Badge variant={status.variant}>{status.label}</Badge>
          </div>
          <p className="mt-1.5 text-[13px] text-muted-foreground">{isError ? 'API not reachable' : `${jobs} of 4 result sets available`}</p>
        </div>
      </aside>
    </>
  )
}

export default function App() {
  const location = useLocation()
  const { theme, toggle } = useTheme()
  const queryClient = useQueryClient()
  const fetching = useIsFetching() > 0
  const health = useHealth()
  const [menuOpen, setMenuOpen] = useState(false)
  const current = FLAT_NAV.find((n) => n.to === location.pathname) || FLAT_NAV[0]
  const connected = Boolean(health.data) && !health.isError

  useEffect(() => { setMenuOpen(false); window.scrollTo?.(0, 0) }, [location.pathname])
  useEffect(() => { document.title = `${current.label} | RetailIQ` }, [current.label])

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} health={health.data} isError={health.isError} />
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open navigation"><Menu className="size-[18px]" /></Button>
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
            <span className="hidden text-muted-foreground sm:inline">Workspace</span>
            <span className="hidden text-muted-foreground sm:inline">/</span>
            <span className="truncate font-medium">{current.label}</span>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <DatasetSwitch />
            <div className="hidden items-center gap-2 rounded-full border bg-card px-3 py-1 text-[13px] sm:flex" role="status">
              <span className={cn('size-2 rounded-full', connected ? 'bg-chart-1' : 'bg-destructive')} />
              {connected ? 'Backend connected' : health.isLoading ? 'Connecting' : 'Backend offline'}
            </div>
            <Button variant="outline" size="icon" onClick={toggle} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} title="Toggle theme">
              {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
            <Button variant="outline" size="icon" onClick={() => queryClient.invalidateQueries()} aria-label="Refresh all data" title="Refresh all data">
              <RefreshCw className={cn('size-4', fetching && 'spin-slow')} />
            </Button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:py-8">
          {health.isError && (
            <div role="alert" className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
              <Activity className="size-4 text-destructive" />
              <div className="min-w-0 flex-1">
                <span className="font-medium">Backend unavailable. </span>
                <span className="text-muted-foreground">{health.error?.message}</span>
              </div>
              <Button size="sm" variant="outline" onClick={() => health.refetch()}>Retry</Button>
            </div>
          )}
          <DatasetBanner />
          <RouteBoundary resetKey={location.pathname}>
            <Suspense fallback={<PageFallback />}>
              <Routes>
                <Route path="/" element={<Overview />} />
                <Route path="/analytics" element={<Analytics />} />
                <Route path="/products" element={<Products />} />
                <Route path="/geography" element={<Geography />} />
                <Route path="/pipeline" element={<Pipeline />} />
                <Route path="/data" element={<DataVerification />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </RouteBoundary>
        </main>
      </div>
    </div>
  )
}
