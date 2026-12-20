import { useState } from 'react'
import { useI18n } from '@/lib/i18n'
import { fmtMoney, type Halalas } from '@/lib/money'

export interface ColumnDatum {
  key: string
  label: string
  value: Halalas
}

function niceMax(v: number): number {
  if (v <= 0) return 100
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p
}

/**
 * One series of money over days: thin columns with a 4 px rounded top on a
 * hairline grid; time runs right-to-left in Arabic. Hover or focus a column
 * for its exact value.
 */
export function Columns({ data, height = 180, label }: { data: ColumnDatum[]; height?: number; label: string }) {
  const { dir, t } = useI18n()
  const [hover, setHover] = useState<string | null>(null)
  const max = niceMax(Math.max(...data.map((d) => d.value), 0))
  const rows = dir === 'rtl' ? [...data].reverse() : data
  const W = 640
  const pad = 36
  const step = (W - pad - 8) / Math.max(rows.length, 1)
  const bar = Math.min(24, step * 0.6)
  const y = (v: number) => height - 22 - (v / max) * (height - 34)
  const shown = rows.find((d) => d.key === hover)

  return (
    <figure className="relative" aria-label={label}>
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
          const x = (dir === 'rtl' ? 8 : pad) + i * step + (step - bar) / 2
          const top = y(d.value)
          const h = Math.max(height - 22 - top, d.value > 0 ? 2 : 0)
          const r = Math.min(4, bar / 2, h)
          return (
            <g key={d.key} tabIndex={0} onMouseEnter={() => setHover(d.key)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(d.key)} onBlur={() => setHover(null)} className="outline-none">
              <rect x={x - (step - bar) / 2} y={8} width={step} height={height - 30} fill="transparent" />
              {h > 0 && <path d={`M${x} ${top + h}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + bar - r}Q${x + bar} ${top} ${x + bar} ${top + r}V${top + h}Z`} className={hover === d.key ? 'fill-chart-bar-hover' : 'fill-chart-bar'} />}
              {(rows.length <= 16 || i % Math.ceil(rows.length / 12) === 0) && (
                <text x={x + bar / 2} y={height - 6} textAnchor="middle" fontSize="10" className="fill-ink-3">
                  {d.label}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      {shown && (
        <figcaption className="pointer-events-none absolute start-1/2 top-0 -translate-x-1/2 rounded-md bg-ink px-2.5 py-1 text-xs text-paper shadow-pop rtl:translate-x-1/2">
          {shown.label} · <span className="num font-semibold">{fmtMoney(shown.value)}</span> {t('cur.SAR')}
        </figcaption>
      )}
    </figure>
  )
}
