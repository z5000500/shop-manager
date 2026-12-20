import { useState } from 'react'
import { useI18n } from '@/lib/i18n'
import { fmtMoney, type Halalas } from '@/lib/money'
import { Legend } from './Bars'

export interface PairDatum {
  key: string
  label: string
  /** the first series (orange), in halalas */
  a: Halalas
  /** the second series (blue), in halalas */
  b: Halalas
}

function niceMax(v: number): number {
  if (v <= 0) return 100
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p
}

/**
 * Two amounts per day side by side (debts and payments): thin columns with a
 * 4 px rounded top and a 2 px gap, a legend naming both, time running
 * right-to-left in Arabic. Hover or focus a day for both amounts.
 */
export function PairColumns({ data, names, height = 190, label }: { data: PairDatum[]; names: [string, string]; height?: number; label: string }) {
  const { dir, t } = useI18n()
  const [hover, setHover] = useState<string | null>(null)
  const max = niceMax(Math.max(...data.map((d) => Math.max(d.a, d.b)), 0))
  const rows = dir === 'rtl' ? [...data].reverse() : data
  const W = 640
  const pad = 36
  const step = (W - pad - 8) / Math.max(rows.length, 1)
  const bar = Math.max(2, Math.min(12, step * 0.34))
  const y = (v: number) => height - 22 - (v / max) * (height - 34)
  const shown = rows.find((d) => d.key === hover)
  const column = (x: number, v: number, cls: string) => {
    const top = y(v)
    const h = Math.max(height - 22 - top, v > 0 ? 2 : 0)
    if (!h) return null
    const r = Math.min(4, bar / 2, h)
    return <path d={`M${x} ${top + h}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + bar - r}Q${x + bar} ${top} ${x + bar} ${top + r}V${top + h}Z`} className={cls} />
  }

  return (
    <figure className="relative min-w-0" aria-label={label}>
      <Legend names={names} />
      <svg viewBox={`0 0 ${W} ${height}`} className="block w-full" role="img" aria-label={label}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={dir === 'rtl' ? 8 : pad} x2={dir === 'rtl' ? W - pad : W - 8} y1={y(max * f)} y2={y(max * f)} className="stroke-chart-grid" strokeWidth="1" />
            <text x={dir === 'rtl' ? W - 4 : 4} y={y(max * f) + 3} textAnchor={dir === 'rtl' ? 'end' : 'start'} fontSize="10" className="num fill-ink-3">
              {Math.round((max * f) / 100).toLocaleString('en-US')}
            </text>
          </g>
        ))}
        {rows.map((d, i) => {
          const x0 = (dir === 'rtl' ? 8 : pad) + i * step
          const x = x0 + (step - (bar * 2 + 2)) / 2
          // the first series sits on the reading start: right in Arabic
          const [first, second] = dir === 'rtl' ? [x + bar + 2, x] : [x, x + bar + 2]
          return (
            <g key={d.key} tabIndex={0} onMouseEnter={() => setHover(d.key)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(d.key)} onBlur={() => setHover(null)} className="outline-none">
              <rect x={x0} y={8} width={step} height={height - 30} className={hover === d.key ? 'fill-paper-2' : 'fill-transparent'} />
              {column(first, d.a, 'fill-chart-a')}
              {column(second, d.b, 'fill-chart-b')}
              {(rows.length <= 16 || i % Math.ceil(rows.length / 12) === 0) && (
                <text x={x0 + step / 2} y={height - 6} textAnchor="middle" fontSize="10" className="fill-ink-3">
                  {d.label}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      {shown && (
        <figcaption className="pointer-events-none absolute start-1/2 top-6 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1 text-xs text-paper shadow-pop rtl:translate-x-1/2">
          {shown.label} · {names[0]} <span className="num font-semibold">{fmtMoney(shown.a)}</span> · {names[1]} <span className="num font-semibold">{fmtMoney(shown.b)}</span> {t('cur.SAR')}
        </figcaption>
      )}
    </figure>
  )
}
