import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@/lib/i18n'
import { fmtMoney, type Halalas } from '@/lib/money'

/** one quarter of the clock day: 0 = 12–6 am, 1 = 6 am–12 pm, 2 = 12–6 pm, 3 = 6 pm–12 am */
export type DayPart = 0 | 1 | 2 | 3

export interface DayPartDatum {
  part: DayPart
  amount: Halalas
  count: number
  /** the part the clock is in now */
  current?: boolean
}

/** the part of the day a moment falls in (owner, 2026-11-27: four equal 6-hour parts) */
export const dayPartOf = (d: Date): DayPart => Math.floor(d.getHours() / 6) as DayPart

const NAMES = { ar: ['الليل', 'الصباح', 'بعد الظهر', 'المساء'], en: ['Night', 'Morning', 'Afternoon', 'Evening'] } as const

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
const rangeOf = (part: DayPart, lang: 'ar' | 'en') => `${hourLabel(part * 6, lang)} – ${hourLabel((part * 6 + 6) % 24, lang)}`

/**
 * Sales in the four parts of the day — one series, one hue, a 4px rounded
 * data end, hairline grid, the largest part labelled and a tooltip on each
 * band. Each part adds up every sale made in it since the working day opened,
 * so a day left open for several days still draws four columns. Mirrored in
 * Arabic so time runs with the reading direction.
 */
export function DayPartColumns({ data, height = 220, label }: { data: DayPartDatum[]; height?: number; label: string }) {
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
  const pad = { top: 20, bottom: 44, axis: 46 }
  const plotW = Math.max(0, width - pad.axis)
  const plotH = height - pad.top - pad.bottom
  const x0 = rtl ? 0 : pad.axis
  const max = useMemo(() => niceScale(Math.max(...data.map((d) => d.amount / 100), 0)), [data])
  const band = data.length ? plotW / data.length : 0
  const barW = Math.min(44, band * 0.5)
  const y = (v: number) => pad.top + plotH - (v / max.top) * plotH
  const bandX = (i: number) => (rtl ? x0 + plotW - (i + 1) * band : x0 + i * band)
  const ticks = [0, 1, 2, 3, 4].map((k) => k * max.step)
  // only the largest part carries its amount; the others show it on hover
  const peak = data.reduce((best, d, i) => (d.amount > (data[best]?.amount ?? 0) ? i : best), 0)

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
            const cx = bandX(i) + band / 2
            const bx = cx - barW / 2
            const r = Math.min(4, h)
            const path = h <= 0 ? '' : `M${bx} ${top + r}Q${bx} ${top} ${bx + r} ${top}H${bx + barW - r}Q${bx + barW} ${top} ${bx + barW} ${top + r}V${pad.top + plotH}H${bx}Z`
            return (
              <g key={d.part}>
                {path && <path d={path} className={d.current ? 'fill-chart-now' : 'fill-chart-bar'} opacity={hover === null || hover === i ? 1 : 0.55} />}
                {i === peak && d.amount > 0 && (
                  <text x={cx} y={top - 7} textAnchor="middle" className="fill-ink-2 text-[11px] font-semibold" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {fmtMoney(d.amount)}
                  </text>
                )}
                <text x={cx} y={height - 25} textAnchor="middle" className="fill-ink-2 text-[12px] font-medium">
                  {NAMES[lang][d.part]}
                </text>
                <text x={cx} y={height - 8} textAnchor="middle" className="fill-ink-3 text-[11px]">
                  {rangeOf(d.part, lang)}
                </text>
                <rect
                  x={bandX(i)}
                  y={pad.top}
                  width={band}
                  height={plotH}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${NAMES[lang][d.part]} ${rangeOf(d.part, lang)}: ${fmtMoney(d.amount)}`}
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
          className="pointer-events-none absolute z-10 min-w-40 -translate-x-1/2 -translate-y-full rounded-xl bg-sheet px-4 py-3 text-xs shadow-pop"
          style={{ left: bandX(hover) + band / 2, top: Math.max(y(data[hover].amount / 100) - 8, 0) }}
        >
          <div className="font-medium text-ink-2">
            {NAMES[lang][data[hover].part]} · {rangeOf(data[hover].part, lang)}
            {data[hover].current ? (lang === 'ar' ? ' · حتى الآن' : ' · so far') : ''}
          </div>
          <div className="num mt-0.5 text-[15px] font-semibold text-ink">{fmtMoney(data[hover].amount)}</div>
          <div className="text-ink-3">{tn('invoices', data[hover].count)}</div>
        </div>
      )}
    </div>
  )
}
