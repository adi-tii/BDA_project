import { ArrowDownUp, Database, Layers3, Workflow } from 'lucide-react'
import { cn } from '@/lib/utils'
import { number } from '@/lib/format'

/**
 * Animated MapReduce flow. The motion reflects real backend state:
 * beams run slowly when idle, quickly while a run is in progress and stop when the API is offline.
 * Output counts are the real key counts of the four result sets.
 */
export function PipelineFlow({ state = 'idle', counts = {}, inputLabel = 'retail_5gb/part-*.tsv' }) {
  const steps = [
    { icon: Database, title: 'Synthetic TSV partitions', sub: inputLabel },
    { icon: Workflow, title: 'Map', sub: 'Emit key and value per transaction' },
    { icon: ArrowDownUp, title: 'Shuffle and sort', sub: 'Group every key together' },
    { icon: Layers3, title: 'Reduce', sub: 'Sum each group' },
  ]
  const outputs = [
    { label: 'Sales by product', value: counts.product, unit: 'products' },
    { label: 'Sales by country', value: counts.country, unit: 'countries' },
    { label: 'Top-selling products', value: counts.quantity, unit: 'products' },
    { label: 'Monthly sales', value: counts.monthly, unit: 'months' },
  ]
  return (
    <div className="flow group/flow flex flex-col gap-2 xl:flex-row xl:items-center xl:gap-0" data-state={state}>
      {steps.map((step, i) => (
        <div key={step.title} className="contents">
          <div
            className="flow-node flex min-w-0 items-start gap-3 rounded-xl border bg-background/50 p-3.5 group-data-[state=offline]/flow:grayscale xl:flex-1"
            style={{ '--i': i }}
          >
            <step.icon className={cn('mt-0.5 size-[18px] shrink-0', i === 1 || i === 3 ? 'text-primary' : 'text-accent-foreground')} />
            <div className="min-w-0">
              <div className="text-sm font-medium leading-tight">{step.title}</div>
              <div className="mt-0.5 break-words text-[13px] leading-snug text-muted-foreground">{step.sub}</div>
            </div>
          </div>
          <div className="flow-beam h-5 w-0.5 self-center xl:h-0.5 xl:w-8 xl:flex-none" style={{ '--i': i }} aria-hidden="true" />
        </div>
      ))}
      <ul className="grid gap-1.5 xl:w-72 xl:flex-none" aria-label="Result sets">
        {outputs.map((o, i) => (
          <li
            key={o.label}
            className="flow-chip flex items-center justify-between gap-3 rounded-lg border bg-background/50 px-3 py-1.5 text-[13px] group-data-[state=offline]/flow:grayscale"
            style={{ '--i': i }}
          >
            <span className="truncate">{o.label}</span>
            <span className="tnum shrink-0 text-muted-foreground">
              <span className="font-medium text-foreground">{o.value == null ? '—' : number(o.value)}</span> {o.unit}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
