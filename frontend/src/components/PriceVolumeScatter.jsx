import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from '@/lib/theme'
import { money, moneyShort, number, numberShort } from '@/lib/format'

const M = { top: 10, right: 12, bottom: 30, left: 52 }
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/**
 * Canvas scatter of units sold (x) against revenue (y) on log scales.
 * Thousands of dots are drawn in one pass, so searching never waits on chart re-rendering.
 */
export function PriceVolumeScatter({ points, matched = [], selected, onSelect, height = 240 }) {
  const { theme } = useTheme()
  const wrap = useRef(null)
  const canvas = useRef(null)
  const [width, setWidth] = useState(0)
  const [hover, setHover] = useState(null)

  useEffect(() => {
    const el = wrap.current
    if (!el) return undefined
    setWidth(el.clientWidth)
    if (typeof ResizeObserver !== 'function') return undefined
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const scales = useMemo(() => {
    if (!points.length) return null
    let xMax = 1, yMin = Infinity, yMax = 1
    for (const p of points) {
      if (p.units_sold > xMax) xMax = p.units_sold
      if (p.revenue < yMin) yMin = p.revenue
      if (p.revenue > yMax) yMax = p.revenue
    }
    const x0 = 0, x1 = Math.ceil(Math.log10(xMax))
    const y0 = Math.floor(Math.log10(Math.max(yMin, 0.01))), y1 = Math.ceil(Math.log10(yMax))
    const w = Math.max(10, width - M.left - M.right), h = height - M.top - M.bottom
    return {
      x0, x1, y0, y1, w, h,
      px: (v) => M.left + ((Math.log10(Math.max(v, 1)) - x0) / (x1 - x0 || 1)) * w,
      py: (v) => M.top + h - ((Math.log10(Math.max(v, 0.01)) - y0) / (y1 - y0 || 1)) * h,
    }
  }, [points, width, height])

  useEffect(() => {
    const c = canvas.current
    if (!c || !scales || !width) return
    const dpr = window.devicePixelRatio || 1
    c.width = width * dpr
    c.height = height * dpr
    const g = c.getContext('2d')
    g.scale(dpr, dpr)
    g.clearRect(0, 0, width, height)
    const grid = css('--border'), muted = css('--muted-foreground'), blue = css('--chart-1'), yellow = css('--chart-4'), orange = css('--primary'), fg = css('--foreground')
    g.font = '12px "Outfit Variable", Outfit, sans-serif'
    g.textBaseline = 'middle'
    // grid + ticks (one per decade)
    g.strokeStyle = grid; g.lineWidth = 1; g.fillStyle = muted
    g.setLineDash([3, 4])
    g.textAlign = 'right'
    for (let e = scales.y0; e <= scales.y1; e++) {
      const y = Math.round(scales.py(10 ** e)) + 0.5
      g.beginPath(); g.moveTo(M.left, y); g.lineTo(M.left + scales.w, y); g.stroke()
      g.fillText(moneyShort(10 ** e), M.left - 8, y)
    }
    g.textAlign = 'center'
    for (let e = scales.x0; e <= scales.x1; e++) {
      const x = Math.round(scales.px(10 ** e)) + 0.5
      g.beginPath(); g.moveTo(x, M.top); g.lineTo(x, M.top + scales.h); g.stroke()
      g.fillText(numberShort(10 ** e), x, M.top + scales.h + 12)
    }
    g.setLineDash([])
    g.fillText('Units sold', M.left + scales.w / 2, height - 6)
    // dots
    const dim = matched.length > 0
    g.fillStyle = blue; g.globalAlpha = dim ? 0.2 : 0.5
    for (const p of points) { g.beginPath(); g.arc(scales.px(p.units_sold), scales.py(p.revenue), 2.2, 0, 6.2832); g.fill() }
    g.globalAlpha = 0.95; g.fillStyle = yellow
    for (const p of matched) { g.beginPath(); g.arc(scales.px(p.units_sold), scales.py(p.revenue), 3, 0, 6.2832); g.fill() }
    g.globalAlpha = 1
    if (selected && selected.units_sold > 0 && selected.revenue > 0) {
      g.beginPath(); g.arc(scales.px(selected.units_sold), scales.py(selected.revenue), 5.5, 0, 6.2832)
      g.fillStyle = orange; g.fill(); g.strokeStyle = fg; g.lineWidth = 1.5; g.stroke()
    }
  }, [points, matched, selected, scales, width, height, theme])

  const nearest = useCallback((e) => {
    if (!scales) return null
    const r = canvas.current.getBoundingClientRect()
    const mx = e.clientX - r.left, my = e.clientY - r.top
    let best = null, bestD = 12 * 12
    for (const p of points) {
      const dx = scales.px(p.units_sold) - mx, dy = scales.py(p.revenue) - my
      const d = dx * dx + dy * dy
      if (d < bestD) { bestD = d; best = p }
    }
    return best ? { p: best, x: mx, y: my } : null
  }, [points, scales])

  return (
    <div ref={wrap} className="relative w-full" style={{ height }}>
      <canvas
        ref={canvas}
        style={{ width: '100%', height }}
        role="img"
        aria-label="Scatter of units sold against revenue for every product, on log scales"
        className={hover ? 'cursor-pointer' : ''}
        onMouseMove={(e) => setHover(nearest(e))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => { const n = nearest(e); if (n) onSelect?.(n.p.product_raw) }}
      />
      {hover && (
        <div className="pointer-events-none absolute z-10 min-w-40 max-w-60 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg" style={{ left: Math.min(hover.x + 12, Math.max(0, width - 250)), top: Math.max(0, hover.y - 56) }}>
          <div className="mb-1 font-medium leading-snug">{hover.p.product}</div>
          <div className="flex justify-between gap-4"><span className="text-muted-foreground">Units sold</span><span className="tnum font-medium">{number(hover.p.units_sold)}</span></div>
          <div className="flex justify-between gap-4"><span className="text-muted-foreground">Revenue</span><span className="tnum font-medium">{money(hover.p.revenue)}</span></div>
          <div className="flex justify-between gap-4"><span className="text-muted-foreground">Per unit</span><span className="tnum font-medium">{money(hover.p.unit_price)}</span></div>
        </div>
      )}
    </div>
  )
}
