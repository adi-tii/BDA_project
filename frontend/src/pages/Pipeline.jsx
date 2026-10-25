import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Activity, CheckCircle2, CircleDashed, Clock, FileCheck2, Info, Loader2, Lock, Play, ShieldCheck, Terminal } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dropdown } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmDialog } from '@/components/dialogs'
import { CopyButton, ErrorState, PageHeader, StatTile } from '@/components/common'
import { api } from '@/lib/api'
import { usePipelineStatus } from '@/lib/queries'
import { useDataset } from '@/lib/dataset'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'

const stagesFor = (synthetic) => [
  synthetic
    ? { title: 'Synthetic dataset', text: 'Read the 5 GB benchmark TSV partitions', file: 'data/synthetic/retail_5gb/part-*.tsv' }
    : { title: 'Cleaned dataset', text: 'Clean the raw Excel file, then read the cleaned TSV', file: 'data/cleaned/online_retail_clean.tsv' },
  { title: 'Map phase', text: 'Turn each record into a key and value', file: 'mapreduce/*/mapper.py' },
  { title: 'Shuffle and reduce', text: 'Group keys and aggregate the metrics', file: 'mapreduce/*/reducer.py' },
  { title: 'Verification', text: 'Re-aggregate the input with exact integer arithmetic and compare every result key',
    file: synthetic ? 'scripts/verify_synthetic_results.py' : 'scripts/verify_results.py' },
  { title: 'Results and charts', text: 'Publish summary tables and visualisations', file: 'scripts/visualize.py' },
]
const MODES = [
  { value: 'local', label: 'Local mode' },
  { value: 'hadoop', label: 'Hadoop cluster' },
]
const ENABLE_CMD = 'source .venv/bin/activate\nRETAIL_ENABLE_PIPELINE=1 uvicorn backend.main:app --port 8000'
const RESULT_LABELS = { sales_by_product: 'Sales by product', sales_by_country: 'Sales by country', top_selling_products: 'Top-selling products', monthly_sales: 'Monthly sales' }

const readLock = () => { try { return sessionStorage.getItem('retailiq-pipeline-locked') === '1' } catch { return false } }
const writeLock = (v) => { try { v ? sessionStorage.setItem('retailiq-pipeline-locked', '1') : sessionStorage.removeItem('retailiq-pipeline-locked') } catch { /* ignore */ } }

function StageRail({ running, passed, stages }) {
  return (
    <ol className="grid gap-2 lg:grid-cols-5" data-state={running ? 'running' : 'idle'}>
      {stages.map((s) => (
        <li key={s.title} className="flow flex flex-col gap-2 rounded-xl border bg-background/50 p-3.5" data-state={running ? 'running' : 'idle'}>
          <div className="flex items-center gap-2">
            {running ? <Loader2 className="spin-slow size-4 text-primary" /> : passed ? <CheckCircle2 className="size-4 text-chart-1" /> : <CircleDashed className="size-4 text-muted-foreground" />}
            <span className="text-sm font-medium leading-tight">{s.title}</span>
          </div>
          <p className="text-[13px] leading-snug text-muted-foreground">{s.text}</p>
          <code className="mt-auto w-fit max-w-full truncate rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground" title={s.file}>{s.file}</code>
        </li>
      ))}
    </ol>
  )
}

export default function Pipeline() {
  const queryClient = useQueryClient()
  const status = usePipelineStatus()
  const { id: datasetId, isSynthetic } = useDataset()
  const [mode, setMode] = useState('hadoop')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [locked, setLocked] = useState(readLock)
  const logRef = useRef(null)

  const run = useMutation({
    mutationFn: () => api.runPipeline(mode, datasetId),
    onSuccess: () => { setConfirmOpen(false); queryClient.invalidateQueries({ queryKey: ['pipeline-status'] }); queryClient.invalidateQueries({ queryKey: ['health'] }) },
    onError: (error) => {
      setConfirmOpen(false)
      if (error?.status === 403) { writeLock(true); setLocked(true) }
    },
  })

  const d = status.data
  const running = d?.status === 'running'
  const manifest = d?.results?.manifest
  const available = d?.results?.jobs_available || []
  const passed = manifest?.verification_status === 'passed'
  const logs = d?.log_tail || []

  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight }, [logs.length])

  const statusLabel = { idle: 'Idle', running: 'Running', succeeded: 'Succeeded', failed: 'Failed' }[d?.status] || 'Unknown'
  const badge = { idle: 'secondary', running: 'info', succeeded: 'success', failed: 'destructive' }[d?.status] || 'secondary'

  return (
    <>
      <PageHeader title="Hadoop pipeline" description="Follow a run from raw rows to verified results. Run state and logs come straight from the FastAPI runner." />
      {status.error && <ErrorState className="mb-4" error={status.error} onRetry={() => status.refetch()} />}

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-12">
          <CardHeader>
            <div>
              <CardTitle>Pipeline stages</CardTitle>
              <CardDescription>The backend reports the overall run, not per-stage timing, so stages show the run as a whole.</CardDescription>
            </div>
            <Badge variant={badge}>{running && <span className="pulse-dot size-1.5 rounded-full bg-current" />}{statusLabel}</Badge>
          </CardHeader>
          <CardContent><StageRail stages={stagesFor(isSynthetic)} running={running} passed={passed && !running} /></CardContent>
        </Card>

        <StatTile className="lg:col-span-3" label="Runner status" icon={Activity} loading={status.isLoading} value={statusLabel} sub={d?.mode ? `${d.mode} mode` : 'No run started this session'} />
        <StatTile className="lg:col-span-3" label="Return code" icon={FileCheck2} loading={status.isLoading} value={d?.return_code ?? '—'} sub="Set when the process exits" />
        <StatTile className="lg:col-span-3" label="Last run started" icon={Clock} loading={status.isLoading} value={d?.started_at ? formatDate(d.started_at) : '—'} sub={d?.finished_at ? `Finished ${formatDate(d.finished_at)}` : 'Not recorded this session'} />
        <StatTile className="lg:col-span-3" label="Result sets" icon={ShieldCheck} loading={status.isLoading} value={`${available.length} of 4`} sub={passed ? 'Verification passed' : 'Not verified'} />

        <Card className="lg:col-span-7">
          <CardHeader>
            <div><CardTitle>Last verified run</CardTitle><CardDescription>Recorded in the result manifest, so it survives backend restarts.</CardDescription></div>
            <Button asChild variant="outline" size="sm"><Link to="/data">Open verification</Link></Button>
          </CardHeader>
          <CardContent>
            {status.isLoading ? <Skeleton className="h-24 w-full" /> : !manifest ? (
              <p className="text-sm text-muted-foreground">No manifest found. Run the pipeline to create one.</p>
            ) : (
              <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
                {[
                  ['Mode', manifest.execution_mode ?? '—'],
                  ['Duration', manifest.duration_seconds != null ? `${manifest.duration_seconds} s` : '—'],
                  ['Verification', manifest.verification_status ?? '—'],
                  ['Started', formatDate(manifest.started_at)],
                  ['Finished', formatDate(manifest.finished_at)],
                  ['Cleaning policy', manifest.cleaning_policy_version ?? 'Not applicable'],
                ].map(([k, v]) => (
                  <div key={k}><dt className="text-[13px] text-muted-foreground">{k}</dt><dd className="mt-0.5 text-sm font-medium">{v}</dd></div>
                ))}
              </dl>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader><div><CardTitle>Run pipeline</CardTitle><CardDescription>Starts a real backend run with the selected mode.</CardDescription></div></CardHeader>
          <CardContent>
            {locked ? (
              <div className="rounded-lg border bg-muted/50 p-4">
                <div className="flex items-center gap-2 text-sm font-medium"><Lock className="size-4 text-chart-4" /> Running is switched off on the server</div>
                <p className="mt-1.5 text-[13px] text-muted-foreground">
                  The API refuses runs unless it starts with <code className="font-mono text-xs">RETAIL_ENABLE_PIPELINE=1</code>. Restart it from the project root with:
                </p>
                <pre className="mt-3 whitespace-pre-wrap break-all rounded-md bg-background p-3 font-mono text-xs leading-relaxed">{ENABLE_CMD}</pre>
                <p className="mt-2 text-xs text-muted-foreground">Activate the virtual environment first: the pipeline script calls <code className="font-mono">python3</code>. Hadoop mode also needs Hadoop running.</p>
                <div className="mt-3 flex gap-2">
                  <CopyButton text={ENABLE_CMD} label="Copy command" />
                  <Button variant="outline" size="sm" onClick={() => { writeLock(false); setLocked(false); run.reset() }}>I restarted the API</Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-[13px] text-muted-foreground" id="mode-label">Execution mode</label>
                  <Dropdown value={mode} onChange={setMode} options={MODES} label="Execution mode" className="w-full" />
                </div>
                <div className="flex gap-2 rounded-lg bg-muted/60 p-3 text-[13px] text-muted-foreground">
                  <Info className="mt-0.5 size-4 shrink-0" />
                  <span>Sends <code className="font-mono text-xs">POST /api/pipeline/run</code>. Execution is off by default on the server. A run replaces the published results.</span>
                </div>
                {isSynthetic && mode === 'local' && (
                  <div className="flex gap-2 rounded-lg border border-chart-4/40 bg-chart-4/10 p-3 text-[13px]">
                    <Info className="mt-0.5 size-4 shrink-0 text-chart-4" />
                    <span>Local mode sorts the whole 5 GB input on one disk and needs several GB of temporary space. Use Hadoop for the synthetic dataset.</span>
                  </div>
                )}
                {run.error && run.error.status !== 403 && <ErrorState error={run.error} />}
                <Button className="w-full" disabled={running || run.isPending} onClick={() => setConfirmOpen(true)}>
                  {running || run.isPending ? <Loader2 className="spin-slow size-4" /> : <Play className="size-4" />}
                  {running ? 'Pipeline running' : 'Run pipeline'}
                </Button>
                <p className="text-xs text-muted-foreground">Nothing is simulated: this starts the real pipeline.</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader>
            <div><CardTitle>Execution logs</CardTitle><CardDescription>Last 50 lines captured by the backend runner</CardDescription></div>
            <Badge>{logs.length} lines</Badge>
          </CardHeader>
          <CardContent>
            <div ref={logRef} className="thin-scroll h-64 overflow-auto rounded-lg border bg-background p-3 font-mono text-xs leading-relaxed" role="log" aria-live="polite">
              {logs.length ? logs.map((line, i) => <div key={i} className="whitespace-pre-wrap break-words">{line}</div>) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted-foreground">
                  <Terminal className="size-5" />
                  <span className="font-sans text-[13px]">No output captured yet. Start a run to stream its log here.</span>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader><div><CardTitle>Result availability</CardTitle><CardDescription>File presence reported by the backend</CardDescription></div></CardHeader>
          <CardContent>
            <ul className="space-y-1">
              {Object.entries(RESULT_LABELS).map(([key, label]) => {
                const ok = available.includes(key)
                return (
                  <li key={key} className="flex items-center justify-between gap-3 border-b py-2.5 text-sm last:border-b-0">
                    <span className="flex items-center gap-2"><CheckCircle2 className={cn('size-4', ok ? 'text-chart-1' : 'text-muted-foreground')} />{label}</span>
                    <span className={cn('text-[13px]', ok ? 'text-muted-foreground' : 'text-chart-4')}>{ok ? 'Available' : 'Missing'}</span>
                  </li>
                )
              })}
            </ul>
            <div className="mt-3 flex items-center justify-between rounded-lg bg-muted/60 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Manifest verification</span>
              <Badge variant={passed ? 'success' : 'warning'}>{passed ? 'Passed' : 'Not passed'}</Badge>
            </div>
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Run the pipeline?"
        confirmLabel={run.isPending ? 'Starting' : `Run in ${mode === 'hadoop' ? 'Hadoop' : 'local'} mode`}
        busy={run.isPending}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => run.mutate()}
      >
        This processes the {isSynthetic ? 'synthetic 5 GB' : 'real UCI Online Retail'} dataset, verifies the four MapReduce jobs and replaces the published results in <code className="font-mono text-xs">results/{datasetId ?? 'output'}</code>. Dashboards update when it finishes.
      </ConfirmDialog>
    </>
  )
}
