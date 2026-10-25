import { AlertTriangle } from 'lucide-react'
import { Segmented } from '@/components/common'
import { useDataset } from '@/lib/dataset'

const KNOWN = [
  { value: 'real', label: 'Real data', title: 'UCI Online Retail (Dec 2010 - Dec 2011)' },
  { value: 'synthetic', label: 'Synthetic 5 GB', title: 'Generated benchmark; not business data' },
]

/** Header control: which dataset every page is showing. Datasets without results yet are hidden. */
export function DatasetSwitch() {
  const { id, setId, datasets } = useDataset()
  const options = KNOWN.filter((o) => datasets.some((d) => d.id === o.value && d.state !== 'missing'))
  if (options.length < 2) {
    const only = KNOWN.find((o) => o.value === id)
    return only ? <span className="hidden rounded-full border bg-card px-3 py-1 text-[13px] sm:inline" title={only.title}>{only.label}</span> : null
  }
  return <Segmented className="hidden sm:inline-flex" label="Dataset" value={id} onChange={setId} options={options} />
}

/** Persistent notice under the header whenever the active dataset is not business data. */
export function DatasetBanner() {
  const { info, isSynthetic } = useDataset()
  if (!info || !isSynthetic) return null
  return (
    <div role="note" className="mb-6 flex items-start gap-3 rounded-lg border border-chart-4/40 bg-chart-4/10 px-4 py-3 text-sm">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-chart-4" />
      <div className="min-w-0">
        <p className="font-medium">Synthetic benchmark data: not business results</p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          {info.description || 'Generated for scalability testing.'}
          {info.warnings?.length ? ` ${info.warnings.join(' ')}` : ''}
        </p>
      </div>
    </div>
  )
}
