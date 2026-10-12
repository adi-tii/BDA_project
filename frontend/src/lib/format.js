const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 2 })
const gbp0 = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 })
const int = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 })

export const money = (value) => gbp.format(Number(value || 0))
export const moneyRound = (value) => gbp0.format(Number(value || 0))
export const number = (value) => int.format(Number(value || 0))
export const pct = (value, digits = 1) => `${Number(value || 0).toFixed(digits)}%`

/** £8.38m, £140k, £950 */
export function moneyShort(value) {
  const v = Number(value || 0)
  const abs = Math.abs(v)
  if (abs >= 1_000_000) return `£${(v / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}m`
  if (abs >= 1_000) return `£${(v / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`
  return `£${v.toFixed(0)}`
}

export function numberShort(value) {
  const v = Number(value || 0)
  const abs = Math.abs(v)
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}m`
  if (abs >= 1_000) return `${(v / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`
  return String(Math.round(v))
}

function parseMonth(value) {
  const [y, m] = String(value).split('-')
  return new Date(Number(y), Number(m) - 1, 1)
}
/** "Nov 2011" (unambiguous: the old "Nov 11" read like a date). */
export const monthLabel = (value) => parseMonth(value).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
/** "Nov ’11" for tight chart axes. */
export const monthShort = (value) => {
  const d = parseMonth(value)
  return `${d.toLocaleDateString('en-GB', { month: 'short' })} ’${String(d.getFullYear()).slice(2)}`
}

export function formatDate(value) {
  if (!value) return 'Not recorded'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
}

export function truncate(text, max = 30) {
  const s = String(text ?? '')
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

export function exportCsv(filename, rows) {
  if (!rows?.length) return
  const keys = Object.keys(rows[0])
  const esc = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`
  const csv = [keys.join(','), ...rows.map((r) => keys.map((k) => esc(r[k])).join(','))].join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * The UCI Online Retail data stops on 9 Dec 2011, so December 2011 is a partial month
 * (see results/summary/executive_summary.md). The API does not expose this, so it is
 * recorded here as a known dataset fact and only applied when that month is present.
 */
export const PARTIAL_MONTHS = { '2011-12': 'Partial month' }
