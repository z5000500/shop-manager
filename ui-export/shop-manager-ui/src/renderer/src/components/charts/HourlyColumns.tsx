import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@/lib/i18n'
import { fmtMoney, type Halalas } from '@/lib/money'

export interface HourDatum {
  hour: number // 0–23, clock hour the column starts at
  amount: Halalas
  count: number
  current?: boolean
}

/** clean axis maximum: 4 steps of 1 / 2 / 2.5 / 5 × 10^k */
function niceScale(max: number): { top: number; step: number } {
  if (max <= 0) return { top: 400, step: 100 }
  const raw = max / 4
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw)!
  return { top: step * 4, step }
}

const hourLabel = (h: number, lang: 'ar' | 'en') => {
  const h12 = h % 12 === 0 ? 12 : h % 12
  const am = h < 12
  return lang === 'ar' ? `${h12} ${am ? 'ص' : 'م'}` : `${h12}${am ? 'am' : 'pm'}`
}

/**
 * Sales per clock hour — one series, one hue, columns ≤ 24px with a 4px
 * rounded data end, hairline grid, hover tooltip on the whole band.
 * Mirrored in Arabic so time runs with the reading direction.
 */
export function HourlyColumns({ data, height = 220, label }: { data: HourDatum[]; height?: number; label: string }) {
  const { lang, dir, tn } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [hover, setHover] = useState<number | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const rtl = dir === 'rtl'
  const pad = { top: 12, bottom: 26, axis: 46 }
  const plotW = Math.max(0, width - pad.axis)
  const plotH = height - pad.top - pad.bottom
  const x0 = rtl ? 0 : pad.axis
  const max = useMemo(() => niceScale(Math.max(...data.map((d) => d.amount / 100), 0)), [data])
  const band = data.length ? plotW / data.length : 0
  const barW = Math.min(24, band * 0.62)
  const y = (v: number) => pad.top + plotH - (v / max.top) * plotH
  const bandX = (i: number) => (rtl ? x0 + plotW - (i + 1) * band : x0 + i * band)
  const ticks = [0, 1, 2, 3, 4].map((k) => k * max.step)
  const every = band < 34 ? 2 : 1

  return (
    <div ref={ref} className="relative" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} className="block overflow-visible">
          {ticks.map((tk) => (
            <g key={tk}>
              <line x1={x0} x2={x0 + plotW} y1={y(tk)} y2={y(tk)} className={tk === 0 ? 'stroke-chart-base' : 'stroke-chart-grid'} strokeWidth="1" shapeRendering="crispEdges" />
              <text x={rtl ? plotW + 8 : pad.axis - 8} y={y(tk)} dy="0.32em" textAnchor={rtl ? 'start' : 'end'} className="fill-ink-3 text-[11px]" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {tk >= 1000 ? `${tk / 1000}K` : tk}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const v = d.amount / 100
            const top = y(v)
            const h = pad.top + plotH - top
            const bx = bandX(i) + (band - barW) / 2
            const r = Math.min(4, h)
            const path = h <= 0 ? '' : `M${bx} ${top + r}Q${bx} ${top} ${bx + r} ${top}H${bx + barW - r}Q${bx + barW} ${top} ${bx + barW} ${top + r}V${pad.top + plotH}H${bx}Z`
            return (
              <g key={d.hour}>
                {path && <path d={path} className={d.current ? 'fill-chart-now' : 'fill-chart-bar'} opacity={hover === null || hover === i ? 1 : 0.55} />}
                {i % every === 0 && (
                  <text x={bandX(i) + band / 2} y={height - 8} textAnchor="middle" className="fill-ink-3 text-[11px]">
                    {hourLabel(d.hour, lang)}
                  </text>
                )}
                <rect
                  x={bandX(i)}
                  y={pad.top}
                  width={band}
                  height={plotH}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${hourLabel(d.hour, lang)}: ${fmtMoney(d.amount)}`}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  className="outline-none"
                />
              </g>
            )
          })}
        </svg>
      )}
      {hover !== null && data[hover] && (
        <div
          className="pointer-events-none absolute z-10 min-w-36 -translate-x-1/2 -translate-y-full rounded-xl bg-sheet px-4 py-3 text-xs shadow-pop"
          style={{ left: bandX(hover) + band / 2, top: Math.max(y(data[hover].amount / 100) - 8, 0) }}
        >
          <div className="font-medium text-ink-2">
            {hourLabel(data[hover].hour, lang)} – {hourLabel((data[hover].hour + 1) % 24, lang)}
            {data[hover].current ? (lang === 'ar' ? ' · حتى الآن' : ' · so far') : ''}
          </div>
          <div className="num mt-0.5 text-[15px] font-semibold text-ink">{fmtMoney(data[hover].amount)}</div>
          <div className="text-ink-3">{tn('invoices', data[hover].count)}</div>
        </div>
      )}
    </div>
  )
}
